// ─── R4-D · ServerFns do convênio da fatia 1 ─────────────────────────────────
// Saldo por senha (view v_authorization_balance), ligação sessão-senha com as
// regras V05-V07, as 3 saídas do aviso "Sem cobertura", cadastro e renovação
// com trilha, e alertas do "Hoje" SEM GRAVAR NADA na leitura.
//
// Papéis (PRD 50, "Permissões da fatia 1"):
//   cadastrar/renovar ............ coordenação, faturamento
//   ligar sessão / 3 saídas ...... coordenação, recepção
//   ler saldo .................... coordenação, recepção, faturamento; terapeuta só
//                                  dos pacientes da própria equipe
//   alertas e trilha ............. coordenação, faturamento
// A clínica vem do vínculo (clinic_members) e toda consulta filtra clinic_id.
// Nada de valor em reais; a senha nunca sai em claro (só mascarada).
// O banco também recusa (RLS TO authenticated + gatilhos), isto é a 1ª barreira.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getClinicMembership } from "@/lib/clinic-auth.server";
import { todayISODate } from "@/lib/date";
import {
  buildInsuranceAlerts,
  insuranceErrorMessage,
  mapBalanceRow,
  ownSlot,
  passwordAccess,
  pickAuthorization,
  planCoverage,
  PRIVATE_AGREEMENT_CHANNELS,
  sessionsToMoveOnRenewal,
  uncoveredMessage,
  validateAuthorizationInput,
  type CandidateAuthorization,
  type PasswordAccess,
  type StoredAlertRow,
  type UnlinkedDoneSession,
} from "@/lib/clinic-insurance.rules";
import type {
  AuthorizationBalance,
  AuthorizationPick,
  InsuranceAlert,
  InsuranceSpecialty,
  UncoveredChoice,
} from "@/types/clinic-financial";

// As views e tabelas da parte D ainda não estão no types.ts gerado (quem
// regenera é a parte A). Até lá, acesso sem tipo só nestes pontos.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabaseAdmin as any;

type Fail = { ok: false; error: string };

const SPECIALTIES = [
  "aba",
  "fono",
  "to",
  "psicologia",
  "fisioterapia",
  "psicomotricidade",
  "musicoterapia",
  "psicopedagogia",
  "outra",
] as const;
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida.");

export const ROLES = {
  write: ["coordinator", "billing"],
  link: ["coordinator", "receptionist"],
  readAll: ["coordinator", "receptionist", "billing"],
  readOwn: ["therapist", "at", "supervisor"],
  alerts: ["coordinator", "billing"],
  revealPassword: ["coordinator", "billing"],
} as const;

async function roleIn(
  clinicId: string,
  userId: string,
  roles: readonly string[],
): Promise<string | null> {
  const member = await getClinicMembership(clinicId, userId);
  return member && roles.includes(member.role) ? member.role : null;
}

async function patientInClinic(patientId: string, clinicId: string): Promise<boolean> {
  const { data } = await db
    .from("patient_profiles")
    .select("id")
    .eq("id", patientId)
    .eq("clinic_id", clinicId)
    .maybeSingle();
  return !!data;
}

async function isCareMember(patientId: string, clinicId: string, userId: string): Promise<boolean> {
  const { data } = await db
    .from("patient_care_team")
    .select("id")
    .eq("clinic_id", clinicId)
    .eq("patient_id", patientId)
    .eq("member_user_id", userId)
    .is("ends_on", null)
    .limit(1);
  return (data ?? []).length > 0;
}

async function audit(userId: string, eventType: string, metadata: Record<string, unknown>) {
  // Só ids e contagens: nunca nome, senha, CID ou texto livre (CLAUDE.md regra 2).
  await supabaseAdmin
    .from("audit_logs")
    .insert({ user_id: userId, event_type: eventType, metadata } as never);
}

async function loadBalances(
  clinicId: string,
  filter: { patientId?: string; ids?: string[] },
  access: PasswordAccess = "nenhum",
) {
  let q = db.from("v_authorization_balance").select("*").eq("clinic_id", clinicId);
  if (filter.patientId) q = q.eq("patient_id", filter.patientId);
  if (filter.ids) q = q.in("authorization_id", filter.ids);
  const { data, error } = await q.order("valid_until", { ascending: true });
  if (error) throw new Error("balance_query_failed"); // S5: sem mensagem do Postgres
  const rows = (data ?? []) as Record<string, unknown>[];
  // Senha só para mascarar; lida à parte e nunca devolvida inteira.
  const ids = rows.map((r) => String(r.authorization_id));
  const pw = new Map<string, string | null>();
  if (ids.length && access !== "nenhum") {
    const { data: auths } = await db
      .from("insurance_authorizations")
      .select("id, password")
      .in("id", ids)
      .eq("clinic_id", clinicId);
    for (const a of (auths ?? []) as { id: string; password: string | null }[])
      pw.set(a.id, a.password);
  }
  if (ids.length && access === "nenhum") {
    // Terapeuta e família: só "senha cadastrada: sim/não", sem ler o valor.
    const { data: auths } = await db
      .from("insurance_authorizations")
      .select("id")
      .in("id", ids)
      .eq("clinic_id", clinicId)
      .not("password", "is", null);
    for (const a of (auths ?? []) as { id: string }[]) pw.set(a.id, "x");
  }
  return rows.map((r) => mapBalanceRow(r, pw.get(String(r.authorization_id)) ?? null, access));
}

async function loadCandidates(
  clinicId: string,
  patientId: string,
  specialty: InsuranceSpecialty | null,
) {
  const balances = await loadBalances(clinicId, { patientId });
  return balances
    .filter((b) => specialty == null || b.specialty == null || b.specialty === specialty)
    .map<CandidateAuthorization>((b) => ({
      authorizationId: b.authorizationId,
      specialty: b.specialty,
      validFrom: b.validFrom,
      validUntil: b.validUntil,
      sessionsRemaining: b.sessionsRemaining,
      sessionsAuthorized: b.sessionsAuthorized,
      remainingAfterScheduled: b.remainingAfterScheduled,
      clinicId,
      patientId: b.patientId,
      status: b.status,
    }));
}

const GENERIC = "Não conseguimos concluir agora. Nada foi alterado. Tente de novo.";

// ─── Saldo por senha (cartão T16 e linha do agendamento) ─────────────────────

export const getAuthorizationBalancesServer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ clinicId: z.string().uuid(), patientId: z.string().uuid().optional() }).parse(d),
  )
  .handler(
    async ({ data, context }): Promise<{ ok: true; balances: AuthorizationBalance[] } | Fail> => {
      const member = await getClinicMembership(data.clinicId, context.userId);
      if (!member) return { ok: false, error: "Sem acesso a esta clínica." };
      const canAll = (ROLES.readAll as readonly string[]).includes(member.role);
      const canOwn = (ROLES.readOwn as readonly string[]).includes(member.role);
      if (!canAll && !canOwn)
        return { ok: false, error: "Seu papel não vê autorizações do plano." };
      if (canOwn && !canAll) {
        if (
          !data.patientId ||
          !(await isCareMember(data.patientId, data.clinicId, context.userId))
        ) {
          return { ok: false, error: "Você só vê o plano das crianças que atende." };
        }
      }
      try {
        const balances = await loadBalances(
          data.clinicId,
          { patientId: data.patientId },
          passwordAccess(member.role),
        );
        return { ok: true, balances };
      } catch {
        return { ok: false, error: "Não conseguimos carregar o saldo do plano. Tente de novo." };
      }
    },
  );

// ─── Cadastro (F1-05) ────────────────────────────────────────────────────────

const authorizationFields = {
  clinicId: z.string().uuid(),
  patientId: z.string().uuid(),
  specialty: z.enum(SPECIALTIES),
  insurancePlan: z.string().trim().min(2).max(120),
  authorizationNumber: z.string().trim().min(1).max(40),
  password: z.string().trim().max(20).optional(),
  validFrom: isoDate,
  validUntil: isoDate,
  sessionsAuthorized: z.number().int(),
  coverageId: z.string().uuid().optional(),
  notes: z.string().max(300).optional(),
};

export const createAuthorizationServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object(authorizationFields).parse(d))
  .handler(
    async ({
      data,
      context,
    }): Promise<{ ok: true; authorizationId: string; linkedSessions: number } | Fail> => {
      if (!(await roleIn(data.clinicId, context.userId, ROLES.write))) {
        return { ok: false, error: "Só a coordenação e o faturamento cadastram autorizações." };
      }
      const errors = validateAuthorizationInput(data);
      if (errors.length) return { ok: false, error: errors.join(" ") };
      if (!(await patientInClinic(data.patientId, data.clinicId))) {
        return { ok: false, error: "Criança não encontrada nesta clínica." };
      }
      const { data: row, error } = await db
        .from("insurance_authorizations")
        .insert({
          clinic_id: data.clinicId,
          patient_profile_id: data.patientId,
          coverage_id: data.coverageId ?? null,
          specialty: data.specialty,
          insurance_plan: data.insurancePlan,
          authorization_number: data.authorizationNumber,
          password: data.password || null,
          password_valid_until: data.password ? data.validUntil : null,
          valid_from: data.validFrom,
          valid_until: data.validUntil,
          sessions_authorized: data.sessionsAuthorized,
          authorized_at: data.validFrom,
          status: "ativa",
          notes: data.notes ?? null,
          created_by: context.userId,
          updated_by: context.userId,
        })
        .select("id")
        .single();
      if (error) {
        if (error.code === "23505")
          return { ok: false, error: "Já existe uma autorização com este número nesta clínica." };
        return { ok: false, error: GENERIC };
      }
      const linked = await attachWaitingSessions(
        data.clinicId,
        data.patientId,
        data.specialty,
        row.id,
        data.validFrom,
        data.validUntil,
      );
      await audit(context.userId, "insurance_authorization_created", {
        clinicId: data.clinicId,
        authorizationId: row.id,
        linkedSessions: linked,
      });
      return { ok: true, authorizationId: row.id, linkedSessions: linked };
    },
  );

/**
 * Sessões agendadas da mesma criança e terapia, no período, que estavam
 * "aguardando liberação" ou "sem cobertura" sem senha passam a contar na nova
 * (doc 52 T16). Só agendadas: realizadas não mudam de senha sozinhas.
 */
async function attachWaitingSessions(
  clinicId: string,
  patientId: string,
  specialty: string,
  authorizationId: string,
  from: string,
  until: string,
): Promise<number> {
  const { data } = await db
    .from("clinic_sessions")
    .update({
      insurance_authorization_id: authorizationId,
      coverage_status: "coberta",
      coverage_note: null,
    })
    .eq("clinic_id", clinicId)
    .eq("patient_id", patientId)
    .eq("specialty", specialty)
    .eq("status", "agendada")
    .is("insurance_authorization_id", null)
    .in("coverage_status", ["pendente_autorizacao", "sem_cobertura", "nao_verificada"])
    .gte("session_date", from)
    .lte("session_date", until)
    .select("id");
  return (data ?? []).length;
}

// ─── Renovação: um caminho só (REVISAO-CONVENIOS P1-3/P1-4) ──────────────────
// Formulário com número, senha, quantidade, início e validade. Linha nova com
// renewal_of; a anterior NÃO é encerrada nem sobrescrita: ela vale até vencer
// ou esgotar (situação calculada pela view), e as sessões que ainda cabiam nela
// continuam cobertas por ela. Só passam para a nova as agendadas que a anterior
// já não cobre. O antigo completeAuthorizationRenewalServer (início = "hoje")
// foi removido.

export const renewAuthorizationServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        clinicId: z.string().uuid(),
        previousId: z.string().uuid(),
        authorizationNumber: z.string().trim().min(1).max(40),
        password: z.string().trim().min(1, "Informe a senha da guia.").max(20),
        validFrom: isoDate,
        validUntil: isoDate,
        sessionsAuthorized: z.number().int(),
      })
      .strict()
      .parse(d),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<{ ok: true; authorizationId: string; movedSessions: number } | Fail> => {
      if (!(await roleIn(data.clinicId, context.userId, ROLES.write))) {
        return { ok: false, error: "Só a coordenação e o faturamento renovam autorizações." };
      }
      const { data: prev } = await db
        .from("insurance_authorizations")
        .select(
          "id, clinic_id, patient_profile_id, specialty, insurance_plan, coverage_id, procedure_code, table_code, deleted_at",
        )
        .eq("id", data.previousId)
        .eq("clinic_id", data.clinicId)
        .maybeSingle();
      if (!prev || prev.deleted_at)
        return { ok: false, error: "Autorização não encontrada nesta clínica." };

      const errors = validateAuthorizationInput({ ...data, specialty: prev.specialty });
      if (errors.length) return { ok: false, error: errors.join(" ") };

      const { data: row, error } = await db
        .from("insurance_authorizations")
        .insert({
          clinic_id: data.clinicId,
          patient_profile_id: prev.patient_profile_id,
          coverage_id: prev.coverage_id,
          specialty: prev.specialty,
          procedure_code: prev.procedure_code,
          table_code: prev.table_code,
          insurance_plan: prev.insurance_plan,
          authorization_number: data.authorizationNumber,
          password: data.password,
          password_valid_until: data.validUntil,
          valid_from: data.validFrom,
          valid_until: data.validUntil,
          sessions_authorized: data.sessionsAuthorized,
          authorized_at: data.validFrom,
          status: "ativa",
          renewal_of: prev.id,
          created_by: context.userId,
          updated_by: context.userId,
        })
        .select("id")
        .single();
      if (error) {
        if (error.code === "23505")
          return { ok: false, error: "Já existe uma autorização com este número nesta clínica." };
        return { ok: false, error: GENERIC };
      }

      // Agendadas da anterior que ela já não cobre e que caem no período novo.
      const { data: prevSessions } = await db
        .from("v_session_coverage")
        .select("session_id, session_date, status, coverage")
        .eq("clinic_id", data.clinicId)
        .eq("authorization_id", prev.id)
        .eq("status", "agendada");
      const toMove = sessionsToMoveOnRenewal(
        (
          (prevSessions ?? []) as {
            session_id: string;
            session_date: string;
            status: string;
            coverage: string;
          }[]
        ).map((x) => ({
          sessionId: x.session_id,
          date: x.session_date,
          status: x.status,
          coverage: x.coverage,
        })),
        data.validFrom,
        data.validUntil,
      );
      let moved = 0;
      if (toMove.length) {
        const { data: movedRows } = await db
          .from("clinic_sessions")
          .update({
            insurance_authorization_id: row.id,
            coverage_status: "coberta",
            coverage_note: null,
          })
          .eq("clinic_id", data.clinicId)
          .eq("insurance_authorization_id", prev.id)
          .eq("status", "agendada")
          .in("id", toMove)
          .select("id");
        moved = (movedRows ?? []).length;
      }
      const attached = await attachWaitingSessions(
        data.clinicId,
        prev.patient_profile_id,
        prev.specialty,
        row.id,
        data.validFrom,
        data.validUntil,
      );
      // Tarefas "Renovar" da anterior: resolvidas por quem renovou.
      await db
        .from("insurance_authorization_alerts")
        .update({
          resolved_at: new Date().toISOString(),
          resolved_by: context.userId,
          resolution: "renovada",
        })
        .eq("clinic_id", data.clinicId)
        .eq("authorization_id", prev.id)
        .is("resolved_at", null);

      const movedSessions = moved + attached;
      await audit(context.userId, "insurance_authorization_renewed", {
        clinicId: data.clinicId,
        authorizationId: row.id,
        renewalOf: prev.id,
        movedSessions,
      });
      return { ok: true, authorizationId: row.id, movedSessions };
    },
  );

// ─── Mostrar a senha (REVISAO-CONVENIOS §3.2) ────────────────────────────────
// Só coordenação e faturamento. Cada clique grava no audit_logs quem, qual
// autorização e quando, nunca o valor. A tela esconde de novo em 30 s.

export const revealAuthorizationPasswordServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ clinicId: z.string().uuid(), authorizationId: z.string().uuid() }).parse(d),
  )
  .handler(async ({ data, context }): Promise<{ ok: true; password: string } | Fail> => {
    if (!(await roleIn(data.clinicId, context.userId, ROLES.revealPassword))) {
      return { ok: false, error: "Só a coordenação e o faturamento veem a senha inteira." };
    }
    const { data: row, error } = await db
      .from("insurance_authorizations")
      .select("id, password")
      .eq("id", data.authorizationId)
      .eq("clinic_id", data.clinicId)
      .is("deleted_at", null)
      .maybeSingle();
    if (error) return { ok: false, error: GENERIC };
    if (!row || !row.password)
      return { ok: false, error: "Esta autorização não tem senha cadastrada." };
    const { error: auditError } = await supabaseAdmin.from("audit_logs").insert({
      user_id: context.userId,
      event_type: "insurance_authorization_password_revealed",
      metadata: { clinicId: data.clinicId, authorizationId: data.authorizationId },
    } as never);
    // Sem auditoria, sem senha.
    if (auditError) return { ok: false, error: GENERIC };
    return { ok: true, password: String(row.password) };
  });

// ─── Responsáveis financeiros (para o aceite do particular) ──────────────────

export const listFinancialGuardiansServer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ clinicId: z.string().uuid(), patientId: z.string().uuid() }).parse(d),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<{ ok: true; guardians: { id: string; name: string }[] } | Fail> => {
      if (!(await roleIn(data.clinicId, context.userId, ROLES.link))) {
        return { ok: false, error: "Só a coordenação e a recepção registram o particular." };
      }
      const { data: rows, error } = await db
        .from("patient_guardians")
        .select("id, full_name")
        .eq("clinic_id", data.clinicId)
        .eq("patient_id", data.patientId)
        .eq("is_financial_guardian", true)
        .is("archived_at", null)
        .order("full_name");
      if (error) return { ok: false, error: GENERIC };
      return {
        ok: true,
        guardians: ((rows ?? []) as { id: string; full_name: string }[]).map((g) => ({
          id: g.id,
          name: g.full_name,
        })),
      };
    },
  );

// ─── Escolha da senha antes de salvar o agendamento (T8) ─────────────────────

export const suggestSessionCoverageServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        clinicId: z.string().uuid(),
        patientId: z.string().uuid(),
        specialty: z.enum(SPECIALTIES).nullable(),
        dates: z.array(isoDate).min(1).max(60),
      })
      .parse(d),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<
      | {
          ok: true;
          results: { date: string; pick: AuthorizationPick }[];
          warning: ReturnType<typeof uncoveredMessage>;
          balances: AuthorizationBalance[];
        }
      | Fail
    > => {
      const role = await roleIn(data.clinicId, context.userId, ROLES.link);
      if (!role) {
        return { ok: false, error: "Só a coordenação e a recepção agendam." };
      }
      if (!(await patientInClinic(data.patientId, data.clinicId))) {
        return { ok: false, error: "Criança não encontrada nesta clínica." };
      }
      try {
        const candidates = await loadCandidates(data.clinicId, data.patientId, data.specialty);
        const results = planCoverage(
          candidates,
          { clinicId: data.clinicId, patientId: data.patientId, specialty: data.specialty },
          data.dates,
        );
        const balances = (
          await loadBalances(data.clinicId, { patientId: data.patientId }, passwordAccess(role))
        ).filter((b) => data.specialty == null || b.specialty === data.specialty);
        return { ok: true, results, warning: uncoveredMessage(results, data.specialty), balances };
      } catch {
        return { ok: false, error: "Não conseguimos conferir o plano agora. Tente de novo." };
      }
    },
  );

// ─── Ligar a sessão à senha (F1-06) ──────────────────────────────────────────
// Sem authorizationId: escolhe sozinho (uma senha válida) ou devolve a escolha.
// Nunca liga senha de outra clínica, de outra criança ou de outra terapia.

export const linkSessionAuthorizationServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        clinicId: z.string().uuid(),
        sessionId: z.string().uuid(),
        authorizationId: z.string().uuid().optional(),
      })
      .parse(d),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<
      | { ok: true; linked: true; authorizationId: string; overLimit: boolean }
      | { ok: true; linked: false; pick: AuthorizationPick }
      | Fail
    > => {
      if (!(await roleIn(data.clinicId, context.userId, ROLES.link))) {
        return { ok: false, error: "Só a coordenação e a recepção ligam sessões ao plano." };
      }
      const { data: s } = await db
        .from("clinic_sessions")
        .select(
          "id, clinic_id, patient_id, specialty, session_date, status, insurance_authorization_id, coverage_status",
        )
        .eq("id", data.sessionId)
        .eq("clinic_id", data.clinicId)
        .maybeSingle();
      if (!s || !s.patient_id) return { ok: false, error: "Sessão não encontrada nesta clínica." };
      if (s.coverage_status === "particular")
        return { ok: false, error: "Sessão particular não usa a autorização do plano." };
      // A própria sessão, se já agendada na senha, não conta contra si mesma (P1-2).
      const today = todayISODate();
      const self = {
        status: String(s.status),
        date: String(s.session_date),
        authorizationId: (s.insurance_authorization_id as string | null) ?? null,
        coverageStatus: s.coverage_status as string | null,
      };
      const usedFor = (ids: string[]) =>
        Object.fromEntries(ids.map((id) => [id, ownSlot(self, id, today)]));

      const candidates = await loadCandidates(data.clinicId, s.patient_id, s.specialty);
      let chosen: string;
      let overLimit = false;
      if (data.authorizationId) {
        const c = candidates.find((x) => x.authorizationId === data.authorizationId);
        if (!c)
          return {
            ok: false,
            error: "Esta autorização não é desta criança, desta terapia ou desta clínica.",
          };
        const pick = pickAuthorization(
          [c],
          {
            clinicId: data.clinicId,
            patientId: s.patient_id,
            specialty: s.specialty,
            date: s.session_date,
          },
          usedFor([c.authorizationId]),
        );
        if (pick.kind === "fora_da_validade") {
          return { ok: false, error: "A data da sessão está fora da validade desta autorização." };
        }
        chosen = c.authorizationId;
        overLimit = pick.kind === "acima_do_autorizado";
      } else {
        const pick = pickAuthorization(
          candidates,
          {
            clinicId: data.clinicId,
            patientId: s.patient_id,
            specialty: s.specialty,
            date: s.session_date,
          },
          usedFor(candidates.map((c) => c.authorizationId)),
        );
        if (pick.kind !== "coberta" && pick.kind !== "acima_do_autorizado")
          return { ok: true, linked: false, pick };
        chosen = pick.authorizationId;
        overLimit = pick.kind === "acima_do_autorizado";
      }

      const { error } = await db
        .from("clinic_sessions")
        .update({
          insurance_authorization_id: chosen,
          coverage_status: overLimit ? "sem_cobertura" : "coberta",
          coverage_note: overLimit ? "Acima do autorizado" : null,
        })
        .eq("id", data.sessionId)
        .eq("clinic_id", data.clinicId);
      if (error) return { ok: false, error: GENERIC };
      await audit(context.userId, "session_authorization_linked", {
        clinicId: data.clinicId,
        sessionId: data.sessionId,
        authorizationId: chosen,
        overLimit,
      });
      return { ok: true, linked: true, authorizationId: chosen, overLimit };
    },
  );

// ─── As 3 saídas do aviso "Sem cobertura" (DX-05) ────────────────────────────

export const decideSessionCoverageServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .discriminatedUnion("choice", [
        z.object({
          choice: z.literal("pendente_autorizacao"),
          clinicId: z.string().uuid(),
          sessionIds: z.array(z.string().uuid()).min(1).max(60),
          reason: z.string().trim().max(300).optional(),
        }),
        z.object({
          choice: z.literal("sem_cobertura"),
          clinicId: z.string().uuid(),
          sessionIds: z.array(z.string().uuid()).min(1).max(60),
          reason: z.string().trim().min(3).max(300),
        }),
        // REVISAO-CONVENIOS §3.1: aceite do responsável financeiro cadastrado,
        // antes da sessão, com canal e motivo. Grava em session_private_agreements.
        z.object({
          choice: z.literal("particular"),
          clinicId: z.string().uuid(),
          sessionIds: z.array(z.string().uuid()).min(1).max(60),
          guardianId: z.string().uuid(),
          agreedAt: z.string().datetime({ offset: true }),
          channel: z.enum(PRIVATE_AGREEMENT_CHANNELS),
          reason: z.string().trim().min(3).max(300),
        }),
      ])
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<{ ok: true; updated: number } | Fail> => {
    if (!(await roleIn(data.clinicId, context.userId, ROLES.link))) {
      return { ok: false, error: "Só a coordenação e a recepção decidem a cobertura." };
    }
    const choice = data.choice as UncoveredChoice;
    if (data.choice === "particular") {
      // Recusa se o plano cobre, desliga da senha e grava o aceite: tudo no banco,
      // numa transação só (record_private_session_agreement).
      const { data: n, error } = await db.rpc("record_private_session_agreement", {
        p_clinic_id: data.clinicId,
        p_session_ids: data.sessionIds,
        p_guardian_id: data.guardianId,
        p_agreed_at: data.agreedAt,
        p_channel: data.channel,
        p_reason: data.reason,
        p_recorded_by: context.userId,
      });
      if (error) return { ok: false, error: insuranceErrorMessage(error) };
      await audit(context.userId, "session_coverage_decided", {
        clinicId: data.clinicId,
        choice,
        sessions: Number(n ?? 0),
        guardianId: data.guardianId,
      });
      return { ok: true, updated: Number(n ?? 0) };
    }
    const { data: rows, error } = await db
      .from("clinic_sessions")
      .update({
        coverage_status: choice,
        coverage_note: data.reason ?? null,
        coverage_decided_by: context.userId,
        coverage_decided_at: new Date().toISOString(),
      })
      .eq("clinic_id", data.clinicId)
      .in("id", data.sessionIds)
      .select("id");
    if (error) return { ok: false, error: insuranceErrorMessage(error) };
    await audit(context.userId, "session_coverage_decided", {
      clinicId: data.clinicId,
      choice,
      sessions: (rows ?? []).length,
    });
    return { ok: true, updated: (rows ?? []).length };
  });

// ─── Alertas do "Hoje" (F1-07): GET que NÃO grava ────────────────────────────
// As tarefas vêm do job generate_insurance_alerts (pg_cron, 06h de São Paulo).
// O que ainda não virou tarefa é calculado na hora, sem INSERT nenhum.

export const getInsuranceAlertsServer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ clinicId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<{ ok: true; alerts: InsuranceAlert[] } | Fail> => {
    if (!(await roleIn(data.clinicId, context.userId, ROLES.alerts))) {
      return { ok: false, error: "Os alertas do plano são da coordenação e do faturamento." };
    }
    try {
      const today = todayISODate();
      const [balances, storedRes, unlinkedRes] = await Promise.all([
        loadBalances(data.clinicId, {}),
        db
          .from("insurance_authorization_alerts")
          .select("id, authorization_id, patient_id, kind, due_date, resolved_at")
          .eq("clinic_id", data.clinicId)
          .is("resolved_at", null),
        db
          .from("clinic_sessions")
          .select("id, patient_id, specialty, session_date")
          .eq("clinic_id", data.clinicId)
          .eq("status", "realizada")
          .is("insurance_authorization_id", null)
          .in("coverage_status", ["nao_verificada", "coberta"])
          .not("patient_id", "is", null)
          .gte("session_date", addDays(today, -30))
          .limit(50),
      ]);
      const patientIds = [
        ...new Set([
          ...balances.map((b) => b.patientId),
          ...((unlinkedRes.data ?? []) as { patient_id: string }[]).map((s) => s.patient_id),
        ]),
      ];
      const names: Record<string, string> = {};
      if (patientIds.length) {
        const { data: pats } = await db
          .from("patient_profiles")
          .select("id, child_full_name")
          .eq("clinic_id", data.clinicId)
          .in("id", patientIds);
        for (const p of (pats ?? []) as { id: string; child_full_name: string }[])
          names[p.id] = firstName(p.child_full_name);
      }
      const alerts = buildInsuranceAlerts({
        stored: (storedRes.data ?? []) as StoredAlertRow[],
        balances,
        unlinkedDone: (
          (unlinkedRes.data ?? []) as {
            id: string;
            patient_id: string;
            specialty: InsuranceSpecialty | null;
            session_date: string;
          }[]
        ).map<UnlinkedDoneSession>((s) => ({
          sessionId: s.id,
          patientId: s.patient_id,
          specialty: s.specialty,
          date: s.session_date,
        })),
        patientNames: names,
        today,
      });
      return { ok: true, alerts };
    } catch {
      return { ok: false, error: "Não conseguimos carregar os alertas do plano. Tente de novo." };
    }
  });

/** Primeiro nome + sobrenome abreviado ("Davi Q."): a lista não expõe nome completo. */
function firstName(full: string): string {
  const parts = full.trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0]}.` : (parts[0] ?? "Criança");
}

function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return dt.toISOString().slice(0, 10);
}

export const resolveInsuranceAlertServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        clinicId: z.string().uuid(),
        alertId: z.string().uuid(),
        resolution: z.enum(["renovada", "dispensada"]),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<{ ok: true } | Fail> => {
    if (!(await roleIn(data.clinicId, context.userId, ROLES.alerts))) {
      return { ok: false, error: "Só a coordenação e o faturamento resolvem alertas do plano." };
    }
    const { error } = await db
      .from("insurance_authorization_alerts")
      .update({
        resolved_at: new Date().toISOString(),
        resolved_by: context.userId,
        resolution: data.resolution,
      })
      .eq("id", data.alertId)
      .eq("clinic_id", data.clinicId)
      .is("resolved_at", null);
    if (error) return { ok: false, error: GENERIC };
    return { ok: true };
  });

// ─── Histórico: trilha de edição e cadeia de renovações (CO-13) ──────────────

export const getAuthorizationHistoryServer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ clinicId: z.string().uuid(), authorizationId: z.string().uuid() }).parse(d),
  )
  .handler(
    async ({
      data,
      context,
    }): Promise<
      | {
          ok: true;
          edits: {
            action: string;
            changedAt: string;
            changes: { field: string; from: string | null; to: string | null }[];
          }[];
          chain: AuthorizationBalance[];
        }
      | Fail
    > => {
      if (!(await roleIn(data.clinicId, context.userId, ROLES.alerts))) {
        return {
          ok: false,
          error: "O histórico da autorização é da coordenação e do faturamento.",
        };
      }
      // Cadeia: sobe pelos renewal_of e desce pelos renewed_by, sempre na mesma clínica.
      const all = await loadBalances(data.clinicId, {});
      const byId = new Map(all.map((b) => [b.authorizationId, b]));
      const start = byId.get(data.authorizationId);
      if (!start) return { ok: false, error: "Autorização não encontrada nesta clínica." };
      let root = start;
      for (let i = 0; i < 50 && root.renewalOf && byId.get(root.renewalOf); i++)
        root = byId.get(root.renewalOf)!;
      const chain: AuthorizationBalance[] = [root];
      for (let i = 0; i < 50; i++) {
        const next = chain[chain.length - 1].renewedBy;
        if (!next || !byId.get(next)) break;
        chain.push(byId.get(next)!);
      }
      const ids = chain.map((c) => c.authorizationId);
      const { data: edits, error } = await db
        .from("insurance_authorization_edits")
        .select("authorization_id, action, changed_fields, changed_at")
        .eq("clinic_id", data.clinicId)
        .in("authorization_id", ids)
        .order("changed_at", { ascending: true });
      if (error)
        return { ok: false, error: "Não conseguimos carregar o histórico. Tente de novo." };
      return {
        ok: true,
        chain,
        edits: (
          (edits ?? []) as {
            action: string;
            changed_fields: Record<string, unknown>;
            changed_at: string;
          }[]
        ).map((e) => ({
          action: e.action,
          changedAt: e.changed_at,
          changes: Object.entries(e.changed_fields ?? {}).map(([field, v]) => {
            const pair =
              v && typeof v === "object" ? (v as { de?: unknown; para?: unknown }) : { para: v };
            const txt = (x: unknown) => (x === undefined || x === null ? null : String(x));
            return { field, from: txt(pair.de), to: txt(pair.para) };
          }),
        })),
      };
    },
  );
