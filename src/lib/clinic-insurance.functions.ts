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
  mapBalanceRow,
  pickAuthorization,
  planCoverage,
  uncoveredMessage,
  validateAuthorizationInput,
  type CandidateAuthorization,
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

async function loadBalances(clinicId: string, filter: { patientId?: string; ids?: string[] }) {
  let q = db.from("v_authorization_balance").select("*").eq("clinic_id", clinicId);
  if (filter.patientId) q = q.eq("patient_id", filter.patientId);
  if (filter.ids) q = q.in("authorization_id", filter.ids);
  const { data, error } = await q.order("valid_until", { ascending: true });
  if (error) throw new Error("balance_query_failed"); // S5: sem mensagem do Postgres
  const rows = (data ?? []) as Record<string, unknown>[];
  // Senha só para mascarar; lida à parte e nunca devolvida inteira.
  const ids = rows.map((r) => String(r.authorization_id));
  const pw = new Map<string, string | null>();
  if (ids.length) {
    const { data: auths } = await db
      .from("insurance_authorizations")
      .select("id, password")
      .in("id", ids)
      .eq("clinic_id", clinicId);
    for (const a of (auths ?? []) as { id: string; password: string | null }[])
      pw.set(a.id, a.password);
  }
  return rows.map((r) => mapBalanceRow(r, pw.get(String(r.authorization_id)) ?? null));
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
        const balances = await loadBalances(data.clinicId, { patientId: data.patientId });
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

// ─── Renovação: linha nova com renewal_of; a anterior não é sobrescrita ─────

export const renewAuthorizationServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        clinicId: z.string().uuid(),
        previousId: z.string().uuid(),
        authorizationNumber: z.string().trim().min(1).max(40),
        password: z.string().trim().max(20).optional(),
        validFrom: isoDate,
        validUntil: isoDate,
        sessionsAuthorized: z.number().int(),
        closePrevious: z.boolean().default(true),
      })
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

      const errors = validateAuthorizationInput({ ...data, specialty: prev.specialty ?? "outra" });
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
          password: data.password || null,
          password_valid_until: data.password ? data.validUntil : null,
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

      // Agendadas da senha antiga que caem no período novo passam para a nova.
      const { data: moved } = await db
        .from("clinic_sessions")
        .update({
          insurance_authorization_id: row.id,
          coverage_status: "coberta",
          coverage_note: null,
        })
        .eq("clinic_id", data.clinicId)
        .eq("insurance_authorization_id", prev.id)
        .eq("status", "agendada")
        .gte("session_date", data.validFrom)
        .lte("session_date", data.validUntil)
        .select("id");
      const attached = await attachWaitingSessions(
        data.clinicId,
        prev.patient_profile_id,
        prev.specialty,
        row.id,
        data.validFrom,
        data.validUntil,
      );
      if (data.closePrevious) {
        await db
          .from("insurance_authorizations")
          .update({
            status: "encerrada",
            updated_by: context.userId,
            updated_at: new Date().toISOString(),
          })
          .eq("id", prev.id)
          .eq("clinic_id", data.clinicId);
      }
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

      const movedSessions = (moved ?? []).length + attached;
      await audit(context.userId, "insurance_authorization_renewed", {
        clinicId: data.clinicId,
        authorizationId: row.id,
        renewalOf: prev.id,
        movedSessions,
      });
      return { ok: true, authorizationId: row.id, movedSessions };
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
      if (!(await roleIn(data.clinicId, context.userId, ROLES.link))) {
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
        const balances = (await loadBalances(data.clinicId, { patientId: data.patientId })).filter(
          (b) => data.specialty == null || b.specialty === data.specialty,
        );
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
        .select("id, clinic_id, patient_id, specialty, session_date, status")
        .eq("id", data.sessionId)
        .eq("clinic_id", data.clinicId)
        .maybeSingle();
      if (!s || !s.patient_id) return { ok: false, error: "Sessão não encontrada nesta clínica." };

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
        const pick = pickAuthorization([c], {
          clinicId: data.clinicId,
          patientId: s.patient_id,
          specialty: s.specialty,
          date: s.session_date,
        });
        if (pick.kind === "fora_da_validade") {
          return { ok: false, error: "A data da sessão está fora da validade desta autorização." };
        }
        chosen = c.authorizationId;
        overLimit = pick.kind === "acima_do_autorizado";
      } else {
        const pick = pickAuthorization(candidates, {
          clinicId: data.clinicId,
          patientId: s.patient_id,
          specialty: s.specialty,
          date: s.session_date,
        });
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
      .object({
        clinicId: z.string().uuid(),
        sessionIds: z.array(z.string().uuid()).min(1).max(60),
        choice: z.enum(["pendente_autorizacao", "sem_cobertura", "particular"]),
        reason: z.string().trim().max(300).optional(),
        familyAgreed: z.boolean().optional(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<{ ok: true; updated: number } | Fail> => {
    if (!(await roleIn(data.clinicId, context.userId, ROLES.link))) {
      return { ok: false, error: "Só a coordenação e a recepção decidem a cobertura." };
    }
    const choice = data.choice as UncoveredChoice;
    if (choice === "sem_cobertura" && !data.reason) {
      return { ok: false, error: "Escreva o motivo para marcar sem cobertura." };
    }
    if (choice === "particular" && !data.familyAgreed) {
      return {
        ok: false,
        error: "Para marcar como particular, confirme que o responsável concordou em pagar.",
      };
    }
    const { data: rows, error } = await db
      .from("clinic_sessions")
      .update({ coverage_status: choice, coverage_note: data.reason ?? null })
      .eq("clinic_id", data.clinicId)
      .in("id", data.sessionIds)
      .select("id");
    if (error) return { ok: false, error: GENERIC };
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
