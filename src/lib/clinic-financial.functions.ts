// ─── ServerFns do Módulo Financeiro (Fase 5) ──────────────────────────────────
// Dados financeiros sensíveis (LGPD).
// Acesso restrito a coordenadores. Recepcionista e terapeuta bloqueados via RLS.

import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { getClinicMembership } from "@/lib/clinic-auth.server";

/** Quem consulta autorizações (sem valores; senha sempre mascarada). */
const AUTH_READ_ROLES = ["coordinator", "receptionist", "billing"];

/** Senha da guia nunca vai inteira para a tela ("****03"). */
function maskAuthPassword<T extends Record<string, unknown>>(row: T): T {
  const pw = row.password;
  return { ...row, password: typeof pw === "string" && pw ? `****${pw.slice(-2)}` : null };
}
import { patientProfileBelongsToClinic } from "@/lib/clinic-tenant-guards.server";

import type {
  InsuranceAuthorization,
  ClinicPaymentRecord,
  AuthorizationAlert,
} from "@/types/clinic-financial";
import { getAlertLevel } from "@/types/clinic-financial";
import {
  isClinicPremium,
  clinicGateError,
  clinicResourceCount,
} from "@/lib/subscription.server";
import { CLINIC_LIMITS } from "@/lib/plan-limits";
import { todayISODate } from "@/lib/date";
import { daysBetween } from "@/lib/clinic-insurance.rules";

// ─── createInsuranceAuthorizationServer ──────────────────────────────────────

export const createInsuranceAuthorizationServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({
      clinicId:            z.string().uuid(),
      patientProfileId:    z.string().uuid(),
      insurancePlan:       z.string().min(1),
      authorizationNumber: z.string().min(1),
      validFrom:           z.string(),
      validUntil:          z.string(),
      sessionsAuthorized:  z.number().int().positive(),
      notes:               z.string().optional(),
    }).parse(d)
  )
  .handler(async ({ data, context }): Promise<{ ok: true; authorizationId: string } | { ok: false; error: string }> => {
    const userId = context.userId;

    const member = await getClinicMembership(data.clinicId, userId);

    if (member?.role !== "coordinator") {
      return { ok: false, error: "Apenas coordenadores podem cadastrar autorizações" };
    }

    // #15: o paciente precisa ser desta clínica.
    if (!(await patientProfileBelongsToClinic(data.patientProfileId, data.clinicId))) {
      return { ok: false, error: "Paciente não encontrado nesta clínica" };
    }

    // Gate freemium da clínica: free = 1 autorização.
    if (!(await isClinicPremium(data.clinicId))) {
      const count = await clinicResourceCount("insurance_authorizations", data.clinicId);
      if (count >= CLINIC_LIMITS.autorizacoes) return clinicGateError("clinica-autorizacoes");
    }

    const { data: auth, error } = await supabaseAdmin
      .from("insurance_authorizations")
      .insert({
        clinic_id:            data.clinicId,
        patient_profile_id:   data.patientProfileId,
        insurance_plan:       data.insurancePlan,
        authorization_number: data.authorizationNumber,
        valid_from:           data.validFrom,
        valid_until:          data.validUntil,
        sessions_authorized:  data.sessionsAuthorized,
        status:               "ativa",
        notes:                data.notes ?? null,
        created_by:           userId,
      })
      .select("id")
      .single();

    if (error) return { ok: false, error: error.message };

    return { ok: true, authorizationId: auth.id };
  });

// ─── listInsuranceAuthorizationsServer ───────────────────────────────────────

export const listInsuranceAuthorizationsServer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({
      clinicId: z.string().uuid(),
      status:   z.string().optional(),
    }).parse(d)
  )
  .handler(async ({ data, context }): Promise<{ ok: true; authorizations: InsuranceAuthorization[]; readOnly?: boolean } | { ok: false; error: string }> => {
    const userId = context.userId;

    const member = await getClinicMembership(data.clinicId, userId);

    // Doc 65 P-03: recepção (e faturamento) consultam autorizações em modo leitura;
    // criar, renovar e editar continuam com a coordenação.
    if (!member || !AUTH_READ_ROLES.includes(member.role)) {
      return { ok: false, error: "Seu papel na clínica não permite ver as autorizações." };
    }

    let q = supabaseAdmin
      .from("insurance_authorizations")
      .select(`
        *,
        patient_profiles!inner(child_full_name)
      `)
      .eq("clinic_id", data.clinicId)
      .filter("deleted_at", "is", null)
      .order("valid_until", { ascending: true });

    if (data.status) {
      q = q.eq("status", data.status);
    }

    const { data: rows, error } = await q;
    if (error) return { ok: false, error: error.message };

    const authorizations = (rows ?? []).map((r: Record<string, unknown>) => ({
      ...(maskAuthPassword(r) as unknown as InsuranceAuthorization),
      patient_name: (r.patient_profiles as { child_full_name: string } | null)?.child_full_name ?? "",
    }));

    return { ok: true, authorizations, readOnly: member.role !== "coordinator" };
  });

// ─── getAuthorizationDetailServer ────────────────────────────────────────────

export const getAuthorizationDetailServer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({
      clinicId:         z.string().uuid(),
      patientProfileId: z.string().uuid(),
    }).parse(d)
  )
  .handler(async ({ data, context }): Promise<{ ok: true; authorizations: InsuranceAuthorization[]; readOnly?: boolean } | { ok: false; error: string }> => {
    const userId = context.userId;

    const member = await getClinicMembership(data.clinicId, userId);

    // Doc 65 P-03: recepção (e faturamento) consultam autorizações em modo leitura;
    // criar, renovar e editar continuam com a coordenação.
    if (!member || !AUTH_READ_ROLES.includes(member.role)) {
      return { ok: false, error: "Seu papel na clínica não permite ver as autorizações." };
    }

    const { data: rows, error } = await supabaseAdmin
      .from("insurance_authorizations")
      .select("*")
      .eq("patient_profile_id", data.patientProfileId)
      // #12: nunca devolver autorização de convênio de outra clínica.
      .eq("clinic_id", data.clinicId)
      .order("created_at", { ascending: false });

    if (error) return { ok: false, error: error.message };

    return {
      ok: true,
      authorizations: (rows ?? []).map((r) => maskAuthPassword(r as Record<string, unknown>)) as unknown as InsuranceAuthorization[],
      readOnly: member.role !== "coordinator",
    };
  });

// ─── startAuthorizationRenewalServer ─────────────────────────────────────────

export const startAuthorizationRenewalServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({
      clinicId:        z.string().uuid(),
      authorizationId: z.string().uuid(),
    }).parse(d)
  )
  .handler(async ({ data, context }): Promise<{ ok: boolean; error?: string }> => {
    const userId = context.userId;

    const member = await getClinicMembership(data.clinicId, userId);

    if (member?.role !== "coordinator") {
      return { ok: false, error: "Apenas coordenadores podem iniciar renovações" };
    }

    const { error } = await supabaseAdmin
      .from("insurance_authorizations")
      .update({ status: "renovacao_em_andamento", updated_at: new Date().toISOString() })
      .eq("id", data.authorizationId)
      .eq("clinic_id", data.clinicId);

    if (error) return { ok: false, error: error.message };
    return { ok: true };
  });

// ─── completeAuthorizationRenewalServer ──────────────────────────────────────

export const completeAuthorizationRenewalServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({
      clinicId:              z.string().uuid(),
      authorizationId:       z.string().uuid(),
      newNumber:             z.string().min(1),
      newValidUntil:         z.string(),
      newSessionsAuthorized: z.number().int().positive(),
    }).parse(d)
  )
  .handler(async ({ data, context }): Promise<{ ok: boolean; error?: string }> => {
    const userId = context.userId;

    const member = await getClinicMembership(data.clinicId, userId);

    if (member?.role !== "coordinator") {
      return { ok: false, error: "Apenas coordenadores podem concluir renovações" };
    }

    // R4-D (F1-05, CO-13): renovar NÃO sobrescreve nem zera o consumo.
    // Cria uma linha nova ligada à anterior (renewal_of); a anterior fica
    // "encerrada" com o saldo final visível no histórico. O saldo vem da view.
    const { data: prev } = await supabaseAdmin
      .from("insurance_authorizations")
      .select("*")
      .eq("id", data.authorizationId)
      .eq("clinic_id", data.clinicId)
      .maybeSingle();
    if (!prev) return { ok: false, error: "Autorização não encontrada nesta clínica." };
    const p = prev as Record<string, unknown>;
    const todayIso = todayISODate();
    if (data.newValidUntil < todayIso) {
      return { ok: false, error: "A nova validade não pode estar no passado." };
    }

    const { error } = await supabaseAdmin.from("insurance_authorizations").insert({
      clinic_id:            data.clinicId,
      patient_profile_id:   p.patient_profile_id as string,
      insurance_plan:       p.insurance_plan as string,
      authorization_number: data.newNumber,
      valid_from:           todayIso,
      valid_until:          data.newValidUntil,
      sessions_authorized:  data.newSessionsAuthorized,
      status:               "ativa",
      created_by:           userId,
      // colunas da R3-51/R4-D (ainda fora do types.ts gerado)
      ...({
        specialty:   p.specialty ?? null,
        coverage_id: p.coverage_id ?? null,
        renewal_of:  data.authorizationId,
        updated_by:  userId,
      } as Record<string, unknown>),
    } as never);
    if (error) {
      if ((error as { code?: string }).code === "23505") {
        return { ok: false, error: "Já existe uma autorização com este número nesta clínica." };
      }
      return { ok: false, error: "Não conseguimos renovar agora. Nada foi alterado. Tente de novo." };
    }

    await supabaseAdmin
      .from("insurance_authorizations")
      .update({ status: "encerrada", updated_at: new Date().toISOString() })
      .eq("id", data.authorizationId)
      .eq("clinic_id", data.clinicId);
    return { ok: true };
  });

// ─── createPaymentRecordServer ────────────────────────────────────────────────

export const createPaymentRecordServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({
      clinicId:         z.string().uuid(),
      patientProfileId: z.string().uuid(),
      paymentType:      z.enum(["convenio", "particular", "misto"]),
      referenceMonth:   z.string(),
      amountCents:      z.number().int().optional(),
      status:           z.enum(["pendente", "pago", "em_atraso"]).default("pendente"),
      notes:            z.string().optional(),
    }).parse(d)
  )
  .handler(async ({ data, context }): Promise<{ ok: boolean; error?: string }> => {
    const userId = context.userId;

    const member = await getClinicMembership(data.clinicId, userId);

    if (member?.role !== "coordinator") {
      return { ok: false, error: "Apenas coordenadores podem registrar pagamentos" };
    }

    // #15: o paciente precisa ser desta clínica.
    if (!(await patientProfileBelongsToClinic(data.patientProfileId, data.clinicId))) {
      return { ok: false, error: "Paciente não encontrado nesta clínica" };
    }

    const { error } = await supabaseAdmin
      .from("clinic_payment_records")
      .insert({
        clinic_id:         data.clinicId,
        patient_profile_id: data.patientProfileId,
        payment_type:      data.paymentType,
        reference_month:   data.referenceMonth,
        amount_cents:      data.amountCents ?? null,
        status:            data.status,
        notes:             data.notes ?? null,
      });

    if (error) return { ok: false, error: error.message };
    return { ok: true };
  });

// ─── listPaymentRecordsServer ─────────────────────────────────────────────────

export const listPaymentRecordsServer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({
      clinicId:         z.string().uuid(),
      patientProfileId: z.string().uuid().optional(),
      month:            z.string().optional(),
    }).parse(d)
  )
  .handler(async ({ data, context }): Promise<{ ok: true; records: ClinicPaymentRecord[] } | { ok: false; error: string }> => {
    const userId = context.userId;

    const member = await getClinicMembership(data.clinicId, userId);

    if (member?.role !== "coordinator") {
      return { ok: false, error: "Acesso financeiro restrito a coordenadores" };
    }

    let q = supabaseAdmin
      .from("clinic_payment_records")
      .select("*")
      .eq("clinic_id", data.clinicId)
      .filter("deleted_at", "is", null)
      .order("reference_month", { ascending: false });

    if (data.patientProfileId) q = q.eq("patient_profile_id", data.patientProfileId);
    if (data.month)            q = q.eq("reference_month", data.month);

    const { data: rows, error } = await q;
    if (error) return { ok: false, error: error.message };

    return { ok: true, records: (rows ?? []) as ClinicPaymentRecord[] };
  });

// ─── getAuthorizationAlertsServer ────────────────────────────────────────────

export const getAuthorizationAlertsServer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({
      clinicId: z.string().uuid(),
    }).parse(d)
  )
  .handler(async ({ data, context }): Promise<{ ok: true; alerts: AuthorizationAlert[] } | { ok: false; error: string }> => {
    const userId = context.userId;

    const member = await getClinicMembership(data.clinicId, userId);

    // Doc 65 P-03: recepção (e faturamento) consultam autorizações em modo leitura;
    // criar, renovar e editar continuam com a coordenação.
    if (!member || !AUTH_READ_ROLES.includes(member.role)) {
      return { ok: false, error: "Seu papel na clínica não permite ver as autorizações." };
    }

    // R4-D (F1-07): este GET NÃO grava mais nada. Antes, cada carga da tela
    // inseria um token e uma comunicação por autorização vencendo (alerta
    // duplicado a cada abertura, apontado pela IA de Produto). As tarefas
    // "Renovar" agora vêm do job generate_insurance_alerts e a lista nova está
    // em getInsuranceAlertsServer (clinic-insurance.functions.ts).
    // O saldo vem da view v_authorization_balance, não do contador legado.
    const db = supabaseAdmin as unknown as { from: (t: string) => any }; // eslint-disable-line @typescript-eslint/no-explicit-any
    const { data: rows, error } = await db
      .from("v_authorization_balance")
      .select("authorization_id, patient_id, insurance_plan, valid_until, sessions_remaining, status, renewed_by")
      .eq("clinic_id", data.clinicId)
      .not("status", "in", "(encerrada,negada,cancelada)")
      .order("valid_until", { ascending: true });

    if (error) return { ok: false, error: "Não conseguimos carregar os alertas. Tente de novo." };

    const list = ((rows ?? []) as Record<string, unknown>[]).filter((r) => !r.renewed_by);
    const ids = list.map((r) => String(r.authorization_id));
    const patientIds = [...new Set(list.map((r) => String(r.patient_id)))];
    const [numbersRes, namesRes] = await Promise.all([
      ids.length
        ? supabaseAdmin.from("insurance_authorizations").select("id, authorization_number").in("id", ids).eq("clinic_id", data.clinicId)
        : Promise.resolve({ data: [] as { id: string; authorization_number: string }[] }),
      patientIds.length
        ? supabaseAdmin.from("patient_profiles").select("id, child_full_name").in("id", patientIds)
        : Promise.resolve({ data: [] as { id: string; child_full_name: string }[] }),
    ]);
    const numbers = new Map(((numbersRes.data ?? []) as { id: string; authorization_number: string }[]).map((n) => [n.id, n.authorization_number]));
    const names = new Map(((namesRes.data ?? []) as { id: string; child_full_name: string }[]).map((n) => [n.id, n.child_full_name]));
    const todayIso = todayISODate();

    const alerts: AuthorizationAlert[] = list.map((r) => {
      const daysUntilExpiry = daysBetween(todayIso, String(r.valid_until));
      return {
        authorizationId:     String(r.authorization_id),
        patientProfileId:    String(r.patient_id),
        patientName:         names.get(String(r.patient_id)) ?? "",
        insurancePlan:       String(r.insurance_plan ?? ""),
        authorizationNumber: numbers.get(String(r.authorization_id)) ?? "",
        daysUntilExpiry,
        sessionsRemaining:   Number(r.sessions_remaining ?? 0),
        alertLevel:          getAlertLevel(daysUntilExpiry),
      };
    }).filter((a) => a.daysUntilExpiry <= 60 || a.sessionsRemaining <= 10);

    return { ok: true, alerts };
  });

// ─── listClinicPatientsServer ─────────────────────────────────────────────────
// Retorna pacientes aprovados da clínica para busca no modal de autorização.

export const listClinicPatientsServer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ clinicId: z.string().uuid() }).parse(d)
  )
  .handler(async ({ data, context }): Promise<{ ok: true; patients: { id: string; name: string }[] } | { ok: false; error: string }> => {
    const userId = context.userId;

    const member = await getClinicMembership(data.clinicId, userId);
    if (!member) return { ok: false, error: "Acesso negado." };

    const { data: rows, error } = await (supabaseAdmin as any)
      .from("patient_profiles")
      .select("id, child_full_name, queue_entry_id, queue_entries!inner(clinic_id)")
      .eq("queue_entries.clinic_id", data.clinicId)
      .order("child_full_name");

    if (error) return { ok: false, error: error.message };

    return {
      ok: true,
      patients: (rows ?? []).map((r: { id: string; child_full_name: string }) => ({
        id: r.id,
        name: r.child_full_name,
      })),
    };
  });
