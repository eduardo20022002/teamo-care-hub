// ─── Autorização por papel da fatia 1 (R4 · parte A) ─────────────────────────
// Server-only. As ServerFns usam service_role (ignora RLS): ESTE módulo é a
// barreira da aplicação; os gatilhos de mesma clínica e a RLS (migrações
// 20261127100000-100600) são a segunda barreira.
//
// Regras:
//  - userId vem SEMPRE do middleware (context.userId), nunca da entrada.
//  - Recurso de outra clínica responde "nao_encontrado" (não vaza que existe).
//  - Toda leitura/escrita filtra por clinic_id.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { ClinicRole, ErrorCode, Result } from "@/types/fatia1";
import { todayISODate } from "@/lib/date";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const db = supabaseAdmin as any; // tabelas novas ainda não estão em types.ts

export class AccessError extends Error {
  constructor(
    public code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export const ok = <T>(data: T): Result<T> => ({ ok: true, data });
export const fail = <T = never>(
  error: ErrorCode,
  message: string,
  extra?: Partial<Extract<Result<T>, { ok: false }>>,
): Result<T> => ({ ok: false, error, message, ...extra });

/** Executa o handler e converte AccessError/erros inesperados em Result. */
export async function run<T>(fn: () => Promise<Result<T>>): Promise<Result<T>> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof AccessError) return fail(e.code, e.message);
    // Nunca devolver detalhe interno; o log fica no servidor sem PII.
    console.error("[clinic] erro interno", (e as { code?: string })?.code ?? "sem_codigo");
    return fail("erro_interno", "Não conseguimos concluir agora. Tente de novo em instantes.");
  }
}

export const CLINICAL_TEAM_ROLES: ClinicRole[] = ["therapist", "at", "supervisor"];

/** Papel ativo do usuário na clínica, ou null. */
export async function getClinicRole(clinicId: string, userId: string): Promise<ClinicRole | null> {
  const { data, error } = await db
    .from("clinic_members")
    .select("role, joined_at, archived_at")
    .eq("clinic_id", clinicId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new Error("clinic_members_query_failed"); // vira erro_interno em run(), não "sem acesso"
  if (!data || !data.joined_at || data.archived_at) return null;
  return data.role as ClinicRole;
}

/** Exige um dos papéis; devolve o papel. */
export async function assertClinicRole(
  clinicId: string,
  userId: string,
  roles: readonly ClinicRole[],
): Promise<ClinicRole> {
  const role = await getClinicRole(clinicId, userId);
  if (!role) throw new AccessError("sem_acesso", "Você não tem acesso a esta clínica.");
  if (!roles.includes(role))
    throw new AccessError("sem_acesso", "Seu papel na clínica não permite esta ação.");
  return role;
}

/** O usuário está na equipe ativa do paciente? */
export async function isCareTeamMember(patientId: string, userId: string): Promise<boolean> {
  const today = todayISODate(); // data local (mesma regra das ServerFns)
  const { data } = await db
    .from("patient_care_team")
    .select("id, starts_on, ends_on")
    .eq("patient_id", patientId)
    .eq("member_user_id", userId);
  return ((data ?? []) as { starts_on: string; ends_on: string | null }[]).some(
    (t) => t.starts_on <= today && (t.ends_on === null || t.ends_on >= today),
  );
}

export type PatientAccessMode = "leitura" | "clinico" | "escrita";

/**
 * O paciente é da clínica E o papel permite o modo pedido.
 *  leitura: coordenação, recepção, faturamento ou equipe do paciente
 *  clinico: coordenação ou equipe do paciente
 *  escrita: coordenação ou recepção
 */
export async function assertPatientAccess(
  clinicId: string,
  patientId: string,
  userId: string,
  mode: PatientAccessMode,
): Promise<{ role: ClinicRole; inCareTeam: boolean }> {
  const role = await getClinicRole(clinicId, userId);
  if (!role) throw new AccessError("sem_acesso", "Você não tem acesso a esta clínica.");
  const { data: p } = await db
    .from("patient_profiles")
    .select("id")
    .eq("id", patientId)
    .eq("clinic_id", clinicId)
    .maybeSingle();
  if (!p) throw new AccessError("nao_encontrado", "Paciente não encontrado.");
  const inCareTeam =
    CLINICAL_TEAM_ROLES.includes(role) || role === "coordinator"
      ? await isCareTeamMember(patientId, userId)
      : false;
  const allowed =
    mode === "escrita"
      ? role === "coordinator" || role === "receptionist"
      : mode === "clinico"
        ? role === "coordinator" || inCareTeam
        : role === "coordinator" || role === "receptionist" || role === "billing" || inCareTeam;
  if (!allowed) {
    // Profissional fora da equipe: tratar como inexistente.
    if (CLINICAL_TEAM_ROLES.includes(role))
      throw new AccessError("nao_encontrado", "Paciente não encontrado.");
    throw new AccessError("sem_acesso", "Seu papel na clínica não permite esta ação.");
  }
  return { role, inCareTeam };
}

export type SessionAccessMode = "ler" | "presenca" | "agenda";

/** Sessão da clínica + papel: agenda (coord/recepção), presença (idem ou o próprio profissional), ler. */
export async function assertSessionAccess(
  clinicId: string,
  sessionId: string,
  userId: string,
  mode: SessionAccessMode,
): Promise<{ role: ClinicRole; session: Record<string, unknown> }> {
  const role = await getClinicRole(clinicId, userId);
  if (!role) throw new AccessError("sem_acesso", "Você não tem acesso a esta clínica.");
  const { data: s } = await db
    .from("clinic_sessions")
    .select("*")
    .eq("id", sessionId)
    .eq("clinic_id", clinicId)
    .maybeSingle();
  if (!s) throw new AccessError("nao_encontrado", "Sessão não encontrada.");
  const isStaff = role === "coordinator" || role === "receptionist";
  const isOwn = s.therapist_user_id === userId;
  let allowed = false;
  if (mode === "agenda") allowed = isStaff;
  else if (mode === "presenca") allowed = isStaff || (CLINICAL_TEAM_ROLES.includes(role) && isOwn);
  else
    allowed =
      isStaff ||
      role === "billing" ||
      isOwn ||
      (CLINICAL_TEAM_ROLES.includes(role) &&
        !!s.patient_id &&
        (await isCareTeamMember(s.patient_id as string, userId)));
  if (!allowed) {
    if (mode === "ler") throw new AccessError("nao_encontrado", "Sessão não encontrada.");
    throw new AccessError("sem_acesso", "Seu papel na clínica não permite esta ação.");
  }
  return { role, session: s };
}

/** Dono da criança (conta da família). */
export async function assertChildOwner(childId: string, userId: string): Promise<void> {
  const { data } = await db
    .from("children")
    .select("id")
    .eq("id", childId)
    .eq("user_id", userId)
    .maybeSingle();
  if (!data)
    throw new AccessError("nao_e_dono_da_crianca", "Só quem cadastrou a criança pode fazer isso.");
}

/** Dono ou cuidador com acesso ativo ("admin" exige papel admin). */
export async function assertChildCareAccess(
  childId: string,
  userId: string,
  level: "ler" | "admin",
): Promise<"dono" | "cuidador"> {
  const { data: own } = await db
    .from("children")
    .select("id")
    .eq("id", childId)
    .eq("user_id", userId)
    .maybeSingle();
  if (own) return "dono";
  const { data: ca } = await db
    .from("care_access")
    .select("role, status, revoked_at")
    .eq("child_id", childId)
    .eq("caregiver_id", userId)
    .maybeSingle();
  const active =
    ca &&
    !ca.revoked_at &&
    (ca.status === "active" || ca.status === "ativo" || ca.status === "approved");
  if (!active || (level === "admin" && ca.role !== "admin")) {
    throw new AccessError("sem_acesso", "Você não tem acesso a esta criança.");
  }
  return "cuidador";
}

/** Crianças que o usuário pode ver (dono + cuidador ativo). */
export async function accessibleChildIds(userId: string): Promise<string[]> {
  const { data: own } = await db.from("children").select("id").eq("user_id", userId);
  const { data: ca } = await db
    .from("care_access")
    .select("child_id, status, revoked_at")
    .eq("caregiver_id", userId);
  const ids = new Set<string>(((own ?? []) as { id: string }[]).map((c) => c.id));
  for (const c of (ca ?? []) as { child_id: string; status: string; revoked_at: string | null }[]) {
    if (!c.revoked_at && ["active", "ativo", "approved"].includes(c.status)) ids.add(c.child_id);
  }
  return [...ids];
}

/** Auditoria server-only (M7 05): só IDs e códigos; nunca nome ou dado de saúde. */
export async function logClinicEvent(
  userId: string | null,
  eventType: string,
  metadata: Record<string, string | number | boolean | null>,
): Promise<void> {
  const { error } = await db
    .from("audit_logs")
    .insert({ user_id: userId, event_type: eventType, metadata });
  if (error) console.error("[clinic] falha ao auditar", eventType);
}

/** Máscara de CPF: "***.***.*91-00". */
export function maskCpf(cpf: string | null | undefined): string | null {
  if (!cpf || !/^\d{11}$/.test(cpf)) return null;
  return `***.***.*${cpf.slice(7, 9)}-${cpf.slice(9)}`;
}
