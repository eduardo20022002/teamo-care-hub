// ─── Pacientes da clínica (fatia 1 · R4 parte A) ─────────────────────────────
// Server-only. Funções puras (userId, input) => Result<T>; as ServerFns em
// src/lib/clinic-patients.functions.ts só repassam o userId do middleware.
//
// Regras:
//  - toda query filtra por clinic_id; paciente de outra clínica = nao_encontrado;
//  - projeção mínima por papel: CPF (sempre mascarado) só para coordenação e
//    recepção; CID nulo para profissional fora da equipe do paciente;
//  - auditoria só com IDs e códigos; nunca logar nome, CPF ou diagnóstico.
import { z } from "zod";
import {
  AccessError,
  CLINICAL_TEAM_ROLES,
  assertClinicRole,
  assertPatientAccess,
  db,
  fail,
  getClinicRole,
  logClinicEvent,
  maskCpf,
  ok,
  run,
} from "@/server/clinic/access.server";
import { loadPeople, type PersonInfo } from "@/server/clinic/members.service";
import { todayISODate } from "@/lib/date";
import {
  CARE_STATUSES,
  can,
  careTeamInput,
  patientInput,
  type CareRole,
  type CareStatus,
  type CareTeamMember,
  type ClinicRole,
  type FamilyLinkState,
  type FamilyLinkView,
  type GuardianInput,
  type GuardianView,
  type LinkRevokeReason,
  type PatientDetail,
  type PatientInput,
  type PatientListItem,
  type PayerType,
  type Result,
  type Specialty,
} from "@/types/fatia1";

// ─── Entradas ────────────────────────────────────────────────────────────────
const uuid = z.string().uuid();

export const listPatientsInput = z.object({
  clinicId: uuid,
  q: z.string().trim().max(120).optional(),
  careStatus: z.enum(CARE_STATUSES).optional(),
  archived: z.boolean().optional(),
});
export type ListPatientsInput = z.infer<typeof listPatientsInput>;

export const getPatientInput = z.object({ clinicId: uuid, patientId: uuid });
export type GetPatientInput = z.infer<typeof getPatientInput>;

export const updatePatientInput = z.intersection(z.object({ patientId: uuid }), patientInput);
export type UpdatePatientInput = z.infer<typeof updatePatientInput>;

export const archivePatientInput = z.object({
  clinicId: uuid,
  patientId: uuid,
  reason: z.string().trim().min(3).max(200),
});
export type ArchivePatientInput = z.infer<typeof archivePatientInput>;

export type CareTeamInput = z.infer<typeof careTeamInput>;

export const endCareTeamInput = z.object({ clinicId: uuid, careTeamId: uuid });
export type EndCareTeamInput = z.infer<typeof endCareTeamInput>;

// ─── Linhas do banco ─────────────────────────────────────────────────────────
interface PatientRow {
  id: string;
  clinic_id: string;
  child_full_name: string;
  child_birthdate: string;
  payer_type: PayerType | null;
  care_status: CareStatus;
  specialties: string[] | null;
  diagnosis_text: string | null;
  cid: string | null;
  school_info: Record<string, unknown> | null;
  address: Record<string, unknown> | null;
  source: "fila" | "manual" | "importacao";
  archived_at: string | null;
}
const PATIENT_LIST_COLUMNS =
  "id, clinic_id, child_full_name, child_birthdate, payer_type, care_status, specialties, archived_at";
const PATIENT_DETAIL_COLUMNS = `${PATIENT_LIST_COLUMNS}, diagnosis_text, cid, school_info, address, source`;

interface GuardianRow {
  id: string;
  full_name: string;
  relationship: string;
  phone: string | null;
  email: string | null;
  cpf: string | null;
  is_legal_guardian: boolean;
  is_financial_guardian: boolean;
  user_id: string | null;
  created_at: string;
}

interface CareTeamRow {
  id: string;
  member_user_id: string;
  care_role: CareRole;
  specialty: Specialty | null;
  starts_on: string;
  ends_on: string | null;
}

interface LinkRow {
  patient_id: string;
  status: "ativo" | "revogado";
  created_at: string;
  accepted_by_user_id: string;
  revoked_at: string | null;
  revoked_by_side: "familia" | "clinica" | null;
  revoke_reason_code: LinkRevokeReason | null;
}
interface InviteRow {
  patient_id: string;
  email_normalized: string;
  expires_at: string;
  used_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

// ─── Utilitários ─────────────────────────────────────────────────────────────
/** Escapa curingas do LIKE (% _ \) para busca literal. */
export function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Nome normalizado para detectar duplicidade: sem acento, minúsculo, espaços simples. */
export function normalizeName(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

function zodFail<T>(error: z.ZodError): Result<T> {
  const first = error.issues[0];
  return fail(
    "dados_invalidos",
    first?.message && !first.message.startsWith("Invalid")
      ? first.message
      : "Confira os dados do cadastro.",
  );
}

function asStringRecord(v: unknown): Record<string, string> | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const out: Record<string, string> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (typeof val === "string") out[k] = val;
  }
  return Object.keys(out).length ? out : null;
}

function schoolName(v: Record<string, unknown> | null): string | null {
  const n = v && typeof v.name === "string" ? v.name : null;
  return n && n.trim() ? n : null;
}

/** Colunas legadas de patient_profiles derivadas do patientInput. */
function patientColumns(p: PatientInput) {
  return {
    child_full_name: p.fullName,
    child_birthdate: p.birthdate,
    payer_type: p.payerType,
    // coluna antiga não aceita "liminar"
    payment_type: p.payerType === "liminar" ? null : p.payerType,
    diagnosis_text: p.diagnosisText,
    cid: p.cid ?? null,
    specialties: [...new Set(p.specialties)],
    care_status: p.careStatus,
    address: p.address ?? {},
    school_info: p.school ? { name: p.school } : {},
    emergency_contacts: p.emergencyContact ? [{ description: p.emergencyContact }] : [],
    family_routine: p.routineNotes ?? null,
  };
}

function guardianColumns(g: GuardianInput) {
  return {
    full_name: g.fullName,
    relationship: g.relationship,
    phone: g.phone ?? null,
    email: g.email ?? null,
    is_legal_guardian: g.isLegalGuardian,
    is_financial_guardian: g.isFinancialGuardian,
  };
}

/** Próxima sessão agendada (>= hoje) por paciente: "AAAA-MM-DDTHH:MM". */
async function nextSessions(clinicId: string, patientIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (patientIds.length === 0) return out;
  const { data, error } = await db
    .from("clinic_sessions")
    .select("patient_id, session_date, start_time")
    .eq("clinic_id", clinicId)
    .eq("status", "agendada")
    .gte("session_date", todayISODate())
    .in("patient_id", patientIds)
    .order("session_date", { ascending: true })
    .order("start_time", { ascending: true });
  if (error) throw error;
  for (const s of (data ?? []) as {
    patient_id: string;
    session_date: string;
    start_time: string;
  }[]) {
    if (!out.has(s.patient_id))
      out.set(s.patient_id, `${s.session_date}T${String(s.start_time).slice(0, 5)}`);
  }
  return out;
}

interface LinkInfo {
  state: FamilyLinkState;
  active: LinkRow | null;
  openInvite: InviteRow | null;
  lastRevoked: LinkRow | null;
}

/** Estado do vínculo com a família: conectada > convite pendente > desfeita > sem convite. */
async function linkInfo(clinicId: string, patientIds: string[]): Promise<Map<string, LinkInfo>> {
  const out = new Map<string, LinkInfo>();
  if (patientIds.length === 0) return out;
  const [{ data: links, error: lErr }, { data: invites, error: iErr }] = await Promise.all([
    db
      .from("patient_child_links")
      .select(
        "patient_id, status, created_at, accepted_by_user_id, revoked_at, revoked_by_side, revoke_reason_code",
      )
      .eq("clinic_id", clinicId)
      .in("patient_id", patientIds),
    db
      .from("patient_link_invites")
      .select("patient_id, email_normalized, expires_at, used_at, revoked_at, created_at")
      .eq("clinic_id", clinicId)
      .in("patient_id", patientIds)
      .is("used_at", null)
      .is("revoked_at", null),
  ]);
  if (lErr) throw lErr;
  if (iErr) throw iErr;
  const now = Date.now();
  for (const id of patientIds) {
    const pl = ((links ?? []) as LinkRow[]).filter((l) => l.patient_id === id);
    const active = pl.find((l) => l.status === "ativo") ?? null;
    const lastRevoked =
      pl
        .filter((l) => l.status === "revogado")
        .sort((a, b) => (b.revoked_at ?? "").localeCompare(a.revoked_at ?? ""))[0] ?? null;
    const openInvite =
      ((invites ?? []) as InviteRow[])
        .filter((i) => i.patient_id === id && new Date(i.expires_at).getTime() > now)
        .sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null;
    const state: FamilyLinkState = active
      ? "conectada"
      : openInvite
        ? "convite_pendente"
        : lastRevoked
          ? "desfeita"
          : "sem_convite";
    out.set(id, { state, active, openInvite, lastRevoked });
  }
  return out;
}

function toListItem(p: PatientRow, link: FamilyLinkState, next: string | null): PatientListItem {
  return {
    id: p.id,
    fullName: p.child_full_name,
    birthdate: p.child_birthdate,
    payerType: p.payer_type ?? null,
    careStatus: p.care_status,
    specialties: (p.specialties ?? []) as Specialty[],
    familyLink: link,
    nextSessionAt: next,
    archived: !!p.archived_at,
  };
}

async function loadPatientRow(
  clinicId: string,
  patientId: string,
  columns = PATIENT_DETAIL_COLUMNS,
): Promise<PatientRow> {
  const { data, error } = await db
    .from("patient_profiles")
    .select(columns)
    .eq("clinic_id", clinicId)
    .eq("id", patientId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new AccessError("nao_encontrado", "Paciente não encontrado.");
  return data as PatientRow;
}

async function buildDetail(
  clinicId: string,
  patientId: string,
  role: ClinicRole,
  inCareTeam: boolean,
): Promise<PatientDetail> {
  const p = await loadPatientRow(clinicId, patientId);
  const [guardiansRes, teamRes, links, next] = await Promise.all([
    db
      .from("patient_guardians")
      .select(
        "id, full_name, relationship, phone, email, cpf, is_legal_guardian, is_financial_guardian, user_id, created_at",
      )
      .eq("clinic_id", clinicId)
      .eq("patient_id", patientId)
      .is("archived_at", null)
      .order("created_at", { ascending: true }),
    db
      .from("patient_care_team")
      .select("id, member_user_id, care_role, specialty, starts_on, ends_on")
      .eq("clinic_id", clinicId)
      .eq("patient_id", patientId),
    linkInfo(clinicId, [patientId]),
    nextSessions(clinicId, [patientId]),
  ]);
  if (guardiansRes.error) throw guardiansRes.error;
  if (teamRes.error) throw teamRes.error;

  const seesCpf = can(role, "readPatientCpf");
  const seesClinical =
    role === "coordinator" || inCareTeam; // S5: recepção e faturamento sem CID/diagnóstico

  const guardians: GuardianView[] = ((guardiansRes.data ?? []) as GuardianRow[]).map((g) => ({
    id: g.id,
    fullName: g.full_name,
    relationship: g.relationship,
    phone: g.phone,
    email: g.email,
    cpfMasked: seesCpf ? maskCpf(g.cpf) : null,
    isLegalGuardian: g.is_legal_guardian,
    isFinancialGuardian: g.is_financial_guardian,
    hasAppAccount: !!g.user_id,
  }));

  const teamRows = (teamRes.data ?? []) as CareTeamRow[];
  const li = links.get(patientId)!;
  const people = await loadPeople([
    ...teamRows.map((t) => t.member_user_id),
    ...(li.active ? [li.active.accepted_by_user_id] : []),
  ]);
  const careTeam: CareTeamMember[] = teamRows
    .map((t) => toCareTeamMember(t, people))
    .sort(
      (a, b) =>
        Number(a.endsOn !== null) - Number(b.endsOn !== null) ||
        b.startsOn.localeCompare(a.startsOn),
    );

  let link: FamilyLinkView | null = null;
  if (li.state !== "sem_convite") {
    const fam = li.active ? people.get(li.active.accepted_by_user_id) : undefined;
    link = {
      state: li.state,
      inviteExpiresAt: li.state === "convite_pendente" ? (li.openInvite?.expires_at ?? null) : null,
      inviteEmail:
        li.state === "convite_pendente" ? (li.openInvite?.email_normalized ?? null) : null,
      connectedAt: li.active?.created_at ?? null,
      // Família sem nome em profiles: não expor o e-mail no lugar do nome.
      connectedByName: fam?.fullName ?? null,
      revokedAt: li.state === "desfeita" ? (li.lastRevoked?.revoked_at ?? null) : null,
      revokedBySide: li.state === "desfeita" ? (li.lastRevoked?.revoked_by_side ?? null) : null,
      revokeReason: li.state === "desfeita" ? (li.lastRevoked?.revoke_reason_code ?? null) : null,
    };
  }

  return {
    ...toListItem(p, li.state, next.get(patientId) ?? null),
    clinicId: p.clinic_id,
    diagnosisText: seesClinical ? p.diagnosis_text : null,
    cid: seesClinical ? p.cid : null,
    school: schoolName(p.school_info),
    address: asStringRecord(p.address),
    guardians,
    careTeam,
    link,
    source: p.source,
  };
}

function toCareTeamMember(t: CareTeamRow, people: Map<string, PersonInfo>): CareTeamMember {
  return {
    id: t.id,
    userId: t.member_user_id,
    name: people.get(t.member_user_id)?.name ?? "Profissional",
    careRole: t.care_role,
    specialty: t.specialty ?? null,
    startsOn: t.starts_on,
    endsOn: t.ends_on,
  };
}

/** Existe outro paciente ativo da clínica com o mesmo nome normalizado e nascimento? */
async function hasDuplicate(
  clinicId: string,
  fullName: string,
  birthdate: string,
  exceptId: string | null,
): Promise<boolean> {
  const { data, error } = await db
    .from("patient_profiles")
    .select("id, child_full_name")
    .eq("clinic_id", clinicId)
    .eq("child_birthdate", birthdate)
    .is("archived_at", null);
  if (error) throw error;
  const target = normalizeName(fullName);
  return ((data ?? []) as { id: string; child_full_name: string }[]).some(
    (r) => r.id !== exceptId && normalizeName(r.child_full_name ?? "") === target,
  );
}

// ─── listPatientsServer ──────────────────────────────────────────────────────
export function listPatients(
  userId: string,
  input: ListPatientsInput,
): Promise<Result<PatientListItem[]>> {
  return run(async () => {
    const parsed = listPatientsInput.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    const { clinicId, q, careStatus, archived } = parsed.data;
    const role = await assertClinicRole(clinicId, userId, [
      "coordinator",
      "receptionist",
      "billing",
      "therapist",
      "at",
      "supervisor",
    ]);

    let restrictTo: string[] | null = null;
    if (CLINICAL_TEAM_ROLES.includes(role)) {
      const today = todayISODate();
      const { data: team, error } = await db
        .from("patient_care_team")
        .select("patient_id, starts_on, ends_on")
        .eq("clinic_id", clinicId)
        .eq("member_user_id", userId)
        .lte("starts_on", today);
      if (error) throw error;
      restrictTo = [
        ...new Set(
          ((team ?? []) as { patient_id: string; ends_on: string | null }[])
            .filter((t) => t.ends_on === null || t.ends_on >= today)
            .map((t) => t.patient_id),
        ),
      ];
      if (restrictTo.length === 0) return ok([]);
    }

    let query = db.from("patient_profiles").select(PATIENT_LIST_COLUMNS).eq("clinic_id", clinicId);
    query = archived ? query.not("archived_at", "is", null) : query.is("archived_at", null);
    if (restrictTo) query = query.in("id", restrictTo);
    if (careStatus) query = query.eq("care_status", careStatus);
    if (q) query = query.ilike("child_full_name", `%${escapeLike(q)}%`);
    const { data, error } = await query.order("child_full_name", { ascending: true }).limit(500);
    if (error) throw error;

    const rows = (data ?? []) as PatientRow[];
    const ids = rows.map((r) => r.id);
    const [links, next] = await Promise.all([linkInfo(clinicId, ids), nextSessions(clinicId, ids)]);
    return ok(
      rows.map((r) =>
        toListItem(r, links.get(r.id)?.state ?? "sem_convite", next.get(r.id) ?? null),
      ),
    );
  });
}

// ─── getPatientServer ────────────────────────────────────────────────────────
export function getPatient(userId: string, input: GetPatientInput): Promise<Result<PatientDetail>> {
  return run(async () => {
    const parsed = getPatientInput.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    const { clinicId, patientId } = parsed.data;
    const { role, inCareTeam } = await assertPatientAccess(clinicId, patientId, userId, "leitura");
    return ok(await buildDetail(clinicId, patientId, role, inCareTeam));
  });
}

// ─── createPatientServer ─────────────────────────────────────────────────────
export function createPatient(
  userId: string,
  input: PatientInput,
): Promise<Result<{ patientId: string; duplicateWarning: boolean }>> {
  return run(async () => {
    const parsed = patientInput.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    const p = parsed.data;
    await assertClinicRole(p.clinicId, userId, ["coordinator", "receptionist"]);

    if (p.queueEntryId) {
      const { data: qe, error } = await db
        .from("queue_entries")
        .select("id")
        .eq("id", p.queueEntryId)
        .eq("clinic_id", p.clinicId)
        .maybeSingle();
      if (error) throw error;
      if (!qe) return fail("nao_encontrado", "Entrada da fila não encontrada.");
    }

    const duplicateWarning = await hasDuplicate(p.clinicId, p.fullName, p.birthdate, null);

    const { data: created, error: insErr } = await db
      .from("patient_profiles")
      .insert({
        clinic_id: p.clinicId,
        ...patientColumns(p),
        child_cpf: p.childCpf ?? null,
        guardians: [],
        queue_entry_id: p.queueEntryId ?? null,
        source: p.queueEntryId ? "fila" : "manual",
        status: "aprovado",
        approved_by: userId,
        approved_at: new Date().toISOString(),
        created_by: userId,
      })
      .select("id")
      .single();
    if (insErr) throw insErr;
    const patientId = created.id as string;

    const { error: gErr } = await db.from("patient_guardians").insert(
      p.guardians.map((g) => ({
        clinic_id: p.clinicId,
        patient_id: patientId,
        ...guardianColumns(g),
        cpf: g.cpf ?? null,
        created_by: userId,
      })),
    );
    if (gErr) {
      // Sem transação no PostgREST: não deixar paciente sem responsável visível.
      await db
        .from("patient_profiles")
        .update({ archived_at: new Date().toISOString() })
        .eq("clinic_id", p.clinicId)
        .eq("id", patientId);
      throw gErr;
    }

    await logClinicEvent(userId, "clinic_patient_created", {
      clinic_id: p.clinicId,
      patient_id: patientId,
      queue_entry_id: p.queueEntryId ?? null,
      guardians: p.guardians.length,
      duplicate_warning: duplicateWarning,
    });
    return ok({ patientId, duplicateWarning });
  });
}

// ─── updatePatientServer ─────────────────────────────────────────────────────
/**
 * Responsáveis: com id = editar (precisa ser deste paciente); sem id = novo;
 * ativos que não vierem = arquivados. CPF ausente ou null = manter o atual
 * (a tela só recebe o CPF mascarado e não consegue reenviá-lo).
 */
export function updatePatient(
  userId: string,
  input: UpdatePatientInput,
): Promise<Result<PatientDetail>> {
  return run(async () => {
    const parsed = updatePatientInput.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    const p = parsed.data;
    const { role, inCareTeam } = await assertPatientAccess(
      p.clinicId,
      p.patientId,
      userId,
      "escrita",
    );
    const current = await loadPatientRow(p.clinicId, p.patientId);
    if (current.archived_at)
      return fail("dados_invalidos", "Paciente arquivado não pode ser editado.");

    const { data: existing, error: exErr } = await db
      .from("patient_guardians")
      .select("id")
      .eq("clinic_id", p.clinicId)
      .eq("patient_id", p.patientId)
      .is("archived_at", null);
    if (exErr) throw exErr;
    const existingIds = new Set(((existing ?? []) as { id: string }[]).map((g) => g.id));
    const inputIds = p.guardians.filter((g) => g.id).map((g) => g.id as string);
    if (inputIds.some((id) => !existingIds.has(id)) || new Set(inputIds).size !== inputIds.length) {
      return fail("dados_invalidos", "Responsável não encontrado neste cadastro.");
    }

    const patch: Record<string, unknown> = {
      ...patientColumns(p),
      updated_at: new Date().toISOString(),
    };
    if (p.childCpf) patch.child_cpf = p.childCpf;
    const { error: upErr } = await db
      .from("patient_profiles")
      .update(patch)
      .eq("clinic_id", p.clinicId)
      .eq("id", p.patientId);
    if (upErr) throw upErr;

    let updated = 0;
    let inserted = 0;
    let archived = 0;
    for (const g of p.guardians.filter((x) => x.id)) {
      const gPatch: Record<string, unknown> = guardianColumns(g);
      if (g.cpf) gPatch.cpf = g.cpf;
      const { error } = await db
        .from("patient_guardians")
        .update(gPatch)
        .eq("clinic_id", p.clinicId)
        .eq("patient_id", p.patientId)
        .eq("id", g.id);
      if (error) throw error;
      updated++;
    }
    const toInsert = p.guardians.filter((x) => !x.id);
    if (toInsert.length) {
      const { error } = await db.from("patient_guardians").insert(
        toInsert.map((g) => ({
          clinic_id: p.clinicId,
          patient_id: p.patientId,
          ...guardianColumns(g),
          cpf: g.cpf ?? null,
          created_by: userId,
        })),
      );
      if (error) throw error;
      inserted = toInsert.length;
    }
    const toArchive = [...existingIds].filter((id) => !inputIds.includes(id));
    if (toArchive.length) {
      const { error } = await db
        .from("patient_guardians")
        .update({ archived_at: new Date().toISOString() })
        .eq("clinic_id", p.clinicId)
        .eq("patient_id", p.patientId)
        .in("id", toArchive);
      if (error) throw error;
      archived = toArchive.length;
    }

    await logClinicEvent(userId, "clinic_patient_updated", {
      clinic_id: p.clinicId,
      patient_id: p.patientId,
      guardians_updated: updated,
      guardians_added: inserted,
      guardians_archived: archived,
    });
    return ok(await buildDetail(p.clinicId, p.patientId, role, inCareTeam));
  });
}

// ─── archivePatientServer ────────────────────────────────────────────────────
export function archivePatient(
  userId: string,
  input: ArchivePatientInput,
): Promise<Result<{ cancelledFutureSessions: number }>> {
  return run(async () => {
    const parsed = archivePatientInput.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    const { clinicId, patientId } = parsed.data;
    await assertClinicRole(clinicId, userId, ["coordinator"]);
    const current = await loadPatientRow(clinicId, patientId, "id, archived_at");

    const now = new Date().toISOString();
    if (!current.archived_at) {
      const { error } = await db
        .from("patient_profiles")
        .update({ archived_at: now, updated_at: now })
        .eq("clinic_id", clinicId)
        .eq("id", patientId);
      if (error) throw error;
    }

    const { data: cancelled, error: sErr } = await db
      .from("clinic_sessions")
      .update({
        status: "cancelada_clinica",
        absence_reason_code: "clinica_cancelou",
        status_change_reason: "paciente arquivado",
        status_changed_by: userId,
        status_changed_at: now,
        updated_at: now,
      })
      .eq("clinic_id", clinicId)
      .eq("patient_id", patientId)
      .eq("status", "agendada")
      .gte("session_date", todayISODate())
      .select("id");
    if (sErr) throw sErr;
    const cancelledFutureSessions = (cancelled ?? []).length;

    // O motivo em texto livre não vai para a auditoria (pode conter dado de saúde).
    await logClinicEvent(userId, "clinic_patient_archived", {
      clinic_id: clinicId,
      patient_id: patientId,
      cancelled_future_sessions: cancelledFutureSessions,
      already_archived: !!current.archived_at,
    });
    return ok({ cancelledFutureSessions });
  });
}

// ─── setCareTeamServer ───────────────────────────────────────────────────────
export function setCareTeam(userId: string, input: CareTeamInput): Promise<Result<CareTeamMember>> {
  return run(async () => {
    const parsed = careTeamInput.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    const d = parsed.data;
    await assertClinicRole(d.clinicId, userId, ["coordinator"]);
    const patient = await loadPatientRow(d.clinicId, d.patientId, "id, archived_at");
    if (patient.archived_at)
      return fail("dados_invalidos", "Paciente arquivado não recebe equipe.");

    const memberRole = await getClinicRole(d.clinicId, d.memberUserId);
    if (!memberRole) return fail("nao_encontrado", "Profissional não encontrado nesta clínica.");
    if (!(["therapist", "at", "supervisor", "coordinator"] as ClinicRole[]).includes(memberRole)) {
      return fail("dados_invalidos", "Este papel não pode fazer parte da equipe do paciente.");
    }

    const specialty = d.specialty ?? null;
    const { data: existing, error: exErr } = await db
      .from("patient_care_team")
      .select("id, member_user_id, care_role, specialty, starts_on, ends_on")
      .eq("clinic_id", d.clinicId)
      .eq("patient_id", d.patientId)
      .eq("member_user_id", d.memberUserId)
      .eq("care_role", d.careRole)
      .is("ends_on", null)
      .maybeSingle();
    if (exErr) throw exErr;

    let row: CareTeamRow;
    if (existing) {
      const { data, error } = await db
        .from("patient_care_team")
        .update({ specialty })
        .eq("clinic_id", d.clinicId)
        .eq("id", existing.id)
        .select("id, member_user_id, care_role, specialty, starts_on, ends_on")
        .single();
      if (error) throw error;
      row = data as CareTeamRow;
    } else {
      const { data, error } = await db
        .from("patient_care_team")
        .insert({
          clinic_id: d.clinicId,
          patient_id: d.patientId,
          member_user_id: d.memberUserId,
          care_role: d.careRole,
          specialty,
          starts_on: todayISODate(),
          created_by: userId,
        })
        .select("id, member_user_id, care_role, specialty, starts_on, ends_on")
        .single();
      if (error) throw error;
      row = data as CareTeamRow;
    }

    await logClinicEvent(userId, "clinic_care_team_set", {
      clinic_id: d.clinicId,
      patient_id: d.patientId,
      care_team_id: row.id,
      member_user_id: d.memberUserId,
      care_role: d.careRole,
      specialty,
      already_existed: !!existing,
    });
    const people = await loadPeople([row.member_user_id]);
    return ok(toCareTeamMember(row, people));
  });
}

// ─── endCareTeamServer ───────────────────────────────────────────────────────
export function endCareTeam(userId: string, input: EndCareTeamInput): Promise<Result<void>> {
  return run(async () => {
    const parsed = endCareTeamInput.safeParse(input);
    if (!parsed.success) return zodFail(parsed.error);
    const { clinicId, careTeamId } = parsed.data;
    await assertClinicRole(clinicId, userId, ["coordinator"]);

    const { data: row, error } = await db
      .from("patient_care_team")
      .select("id, patient_id, member_user_id, starts_on, ends_on")
      .eq("clinic_id", clinicId)
      .eq("id", careTeamId)
      .maybeSingle();
    if (error) throw error;
    if (!row) return fail("nao_encontrado", "Vínculo de equipe não encontrado.");
    if (row.ends_on) return ok(undefined);

    const today = todayISODate();
    // Vínculo que ainda não começou: encerra no próprio início (CHECK ends_on >= starts_on).
    const endsOn = row.starts_on > today ? row.starts_on : today;
    const { error: upErr } = await db
      .from("patient_care_team")
      .update({ ends_on: endsOn })
      .eq("clinic_id", clinicId)
      .eq("id", careTeamId);
    if (upErr) throw upErr;

    await logClinicEvent(userId, "clinic_care_team_ended", {
      clinic_id: clinicId,
      patient_id: row.patient_id,
      care_team_id: careTeamId,
      member_user_id: row.member_user_id,
    });
    return ok(undefined);
  });
}
