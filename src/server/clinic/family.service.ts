// ─── Visão da família sobre a agenda da clínica (fatia 1 · A) ────────────────
// Server-only. A família só vê sessões de pacientes com vínculo ATIVO a uma
// criança que ela pode ver, e só os campos de FamilyClinicSession: nunca nota
// interna, cobertura, guia, valores ou nome de outras crianças.
import {
  AccessError,
  accessibleChildIds,
  assertChildCareAccess,
  db,
  fail,
  logClinicEvent,
  ok,
  run,
} from "@/server/clinic/access.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { APP_TIME_ZONE } from "@/lib/date";
import {
  familyConfirmInput,
  familySessionsInput,
  type FamilyClinicSession,
  type FamilyConfirmation,
  type Result,
  type SessionLocation,
  type SessionStatus,
  type Specialty,
} from "@/types/fatia1";
import type { z } from "zod";

const MAX_RANGE_DAYS = 366;

// Colunas lidas de clinic_sessions para a família (lista fechada).
const FAMILY_SESSION_COLUMNS =
  "id, clinic_id, patient_id, session_date, start_time, duration_minutes, specialty, therapist_user_id, " +
  "location, room_id, status, session_type, replacement_of_session_id, family_confirmation, family_note";

interface SessionRow {
  id: string;
  clinic_id: string;
  patient_id: string;
  session_date: string;
  start_time: string;
  duration_minutes: number | null;
  specialty: Specialty | null;
  therapist_user_id: string;
  location: SessionLocation;
  room_id: string | null;
  status: SessionStatus;
  session_type: string;
  replacement_of_session_id: string | null;
  family_confirmation: FamilyConfirmation;
  family_note: string | null;
}

interface ActiveLink {
  linkId: string;
  childId: string;
  clinicId: string;
  patientId: string;
}

// ─── Utilitários compartilhados ──────────────────────────────────────────────
const localFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: APP_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "AAAA-MM-DDTHH:MM" de agora no fuso do app. */
export function nowLocalStamp(now: Date = new Date()): string {
  const p: Record<string, string> = {};
  for (const part of localFmt.formatToParts(now)) p[part.type] = part.value;
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** A sessão (data/hora local da clínica) ainda não começou? */
export function isSessionInFuture(
  date: string,
  startTime: string,
  now: Date = new Date(),
): boolean {
  return `${date}T${startTime.slice(0, 5)}` > nowLocalStamp(now);
}

/** Nomes de exibição (profiles.full_name, senão metadado da conta). Nunca e-mail. */
export async function displayNames(userIds: string[]): Promise<Map<string, string>> {
  const ids = [...new Set(userIds.filter(Boolean))];
  const out = new Map<string, string>();
  if (!ids.length) return out;
  const { data } = await db.from("profiles").select("id, full_name").in("id", ids);
  for (const p of (data ?? []) as { id: string; full_name: string | null }[]) {
    if (p.full_name?.trim()) out.set(p.id, p.full_name.trim());
  }
  for (const id of ids) {
    if (out.has(id)) continue;
    try {
      const { data: u } = await supabaseAdmin.auth.admin.getUserById(id);
      const meta = (u?.user?.user_metadata ?? {}) as {
        full_name?: unknown;
        display_name?: unknown;
        name?: unknown;
      };
      const n = [meta.full_name, meta.display_name, meta.name].find(
        (v) => typeof v === "string" && v.trim(),
      ) as string | undefined;
      if (n) out.set(id, n.trim());
    } catch {
      /* sem nome: usa o padrão */
    }
  }
  return out;
}

export function firstNameOf(full: string | undefined, fallback = "Profissional"): string {
  return full?.trim().split(/\s+/)[0] || fallback;
}

/**
 * S4: a família só lê a agenda com a finalidade 'vinculo_clinica' ativa no
 * livro de consentimento (clinic_link_purpose_active, chamada como servidor).
 */
export async function linkPurposeActive(linkId: string, purpose = "vinculo_clinica") {
  const { data, error } = await db.rpc("clinic_link_purpose_active", {
    p_link_id: linkId,
    p_purpose: purpose,
  });
  if (error) throw error;
  return data === true;
}

async function activeLinksForUser(userId: string, onlyChildId?: string): Promise<ActiveLink[]> {
  const childIds = await accessibleChildIds(userId);
  const scope = onlyChildId ? childIds.filter((c) => c === onlyChildId) : childIds;
  if (!scope.length) return [];
  const { data, error } = await db
    .from("patient_child_links")
    .select("id, child_id, clinic_id, patient_id")
    .in("child_id", scope)
    .eq("status", "ativo");
  if (error) throw error;
  const rows = (data ?? []) as {
    id: string;
    child_id: string;
    clinic_id: string;
    patient_id: string;
  }[];
  const out: ActiveLink[] = [];
  for (const l of rows) {
    if (!(await linkPurposeActive(l.id))) continue;
    out.push({ linkId: l.id, childId: l.child_id, clinicId: l.clinic_id, patientId: l.patient_id });
  }
  return out;
}

/** min_notice_hours da versão mais recente da política de cada clínica (padrão 24). */
async function minNoticeByClinic(clinicIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!clinicIds.length) return out;
  const { data } = await db
    .from("clinic_attendance_policies")
    .select("clinic_id, version, min_notice_hours, valid_from")
    .in("clinic_id", clinicIds)
    .lte("valid_from", new Date().toISOString())
    .order("version", { ascending: false });
  for (const p of (data ?? []) as { clinic_id: string; min_notice_hours: number }[]) {
    if (!out.has(p.clinic_id)) out.set(p.clinic_id, p.min_notice_hours);
  }
  return out;
}

async function toFamilySessions(
  rows: SessionRow[],
  links: ActiveLink[],
): Promise<FamilyClinicSession[]> {
  if (!rows.length) return [];
  const linkByPatient = new Map(links.map((l) => [`${l.clinicId}:${l.patientId}`, l]));
  const clinicIds = [...new Set(rows.map((r) => r.clinic_id))];
  const roomIds = [...new Set(rows.map((r) => r.room_id).filter(Boolean))] as string[];
  const sessionIds = rows.map((r) => r.id);

  const [clinicsRes, roomsRes, notesRes, names, notice] = await Promise.all([
    db.from("clinics").select("id, name").in("id", clinicIds),
    roomIds.length
      ? db.from("clinic_rooms").select("id, name").in("id", roomIds)
      : Promise.resolve({ data: [] }),
    db
      .from("clinic_session_family_notes")
      .select("session_id, body, published_at")
      .in("session_id", sessionIds)
      .eq("status", "publicado"),
    displayNames(rows.map((r) => r.therapist_user_id)),
    minNoticeByClinic(clinicIds),
  ]);
  const clinicName = new Map(
    ((clinicsRes.data ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name]),
  );
  const roomName = new Map(
    ((roomsRes.data ?? []) as { id: string; name: string }[]).map((r) => [r.id, r.name]),
  );
  const notes = new Map(
    (
      (notesRes.data ?? []) as { session_id: string; body: string; published_at: string | null }[]
    ).map((n) => [n.session_id, n]),
  );
  const now = new Date();

  const out: FamilyClinicSession[] = [];
  for (const r of rows) {
    const link = linkByPatient.get(`${r.clinic_id}:${r.patient_id}`);
    if (!link) continue;
    const note = notes.get(r.id);
    const startTime = (r.start_time ?? "").slice(0, 5);
    out.push({
      id: r.id,
      childId: link.childId,
      linkId: link.linkId,
      minNoticeHours: notice.get(r.clinic_id) ?? 24,
      clinicName: clinicName.get(r.clinic_id) ?? "Clínica",
      date: r.session_date,
      startTime,
      durationMinutes: r.duration_minutes ?? null,
      specialty: r.specialty ?? null,
      professionalFirstName: firstNameOf(names.get(r.therapist_user_id)),
      location: r.location,
      roomName: r.room_id ? (roomName.get(r.room_id) ?? null) : null,
      status: r.status,
      isReplacement: r.session_type === "reposicao" || !!r.replacement_of_session_id,
      familyConfirmation: r.family_confirmation ?? "pendente",
      canChangeConfirmation:
        r.status === "agendada" && isSessionInFuture(r.session_date, startTime, now),
      familyNote: r.family_note ?? null,
      clinicMessage: note ? { body: note.body, publishedAt: note.published_at ?? "" } : null,
    });
  }
  return out;
}

// ─── listFamilyClinicSessions ────────────────────────────────────────────────
export function listFamilyClinicSessions(
  userId: string,
  input: z.infer<typeof familySessionsInput>,
): Promise<Result<FamilyClinicSession[]>> {
  return run(async () => {
    if (input.to < input.from) return fail("dados_invalidos", "A data final vem antes da inicial.");
    const days =
      (Date.parse(`${input.to}T00:00:00Z`) - Date.parse(`${input.from}T00:00:00Z`)) / 86_400_000;
    if (!(days <= MAX_RANGE_DAYS))
      return fail("dados_invalidos", "Escolha um período de até um ano.");
    if (input.childId && !(await accessibleChildIds(userId)).includes(input.childId)) {
      return fail("nao_encontrado", "Criança não encontrada.");
    }
    const links = await activeLinksForUser(userId, input.childId);
    if (!links.length) return ok([]);

    const rows: SessionRow[] = [];
    for (const clinicId of new Set(links.map((l) => l.clinicId))) {
      const patientIds = links.filter((l) => l.clinicId === clinicId).map((l) => l.patientId);
      const { data, error } = await db
        .from("clinic_sessions")
        .select(FAMILY_SESSION_COLUMNS)
        .eq("clinic_id", clinicId)
        .in("patient_id", patientIds)
        .gte("session_date", input.from)
        .lte("session_date", input.to)
        .order("session_date", { ascending: true })
        .order("start_time", { ascending: true });
      if (error) throw error;
      rows.push(...((data ?? []) as SessionRow[]));
    }
    rows.sort((a, b) =>
      `${a.session_date}${a.start_time}`.localeCompare(`${b.session_date}${b.start_time}`),
    );
    return ok(await toFamilySessions(rows, links));
  });
}

// ─── confirmFamilySessions ───────────────────────────────────────────────────
export function confirmFamilySessions(
  userId: string,
  input: z.infer<typeof familyConfirmInput>,
): Promise<Result<FamilyClinicSession[]>> {
  return run(async () => {
    const ids = [...new Set(input.sessionIds)];
    const { data, error } = await db
      .from("clinic_sessions")
      .select(FAMILY_SESSION_COLUMNS + ", absence_notified_by")
      .in("id", ids);
    if (error) throw error;
    const rows = (data ?? []) as (SessionRow & { absence_notified_by: string | null })[];
    if (rows.length !== ids.length) return fail("nao_encontrado", "Sessão não encontrada.");

    const visibleChildren = new Set(await accessibleChildIds(userId));
    const links: ActiveLink[] = [];
    for (const r of rows) {
      if (!r.patient_id) return fail("nao_encontrado", "Sessão não encontrada.");
      // S4: um vínculo por responsável legal; vale o que alcança uma criança visível
      // e tem a finalidade 'vinculo_clinica' ativa.
      const { data: ls } = await db
        .from("patient_child_links")
        .select("id, child_id, clinic_id, patient_id")
        .eq("clinic_id", r.clinic_id)
        .eq("patient_id", r.patient_id)
        .eq("status", "ativo");
      let l: { id: string; child_id: string; clinic_id: string; patient_id: string } | null = null;
      for (const cand of (ls ?? []) as {
        id: string;
        child_id: string;
        clinic_id: string;
        patient_id: string;
      }[]) {
        if (visibleChildren.has(cand.child_id) && (await linkPurposeActive(cand.id))) {
          l = cand;
          break;
        }
      }
      // Sem vínculo ativo ou criança fora do alcance: não vazar que a sessão existe.
      if (!l) return fail("nao_encontrado", "Sessão não encontrada.");
      await assertChildCareAccess(l.child_id as string, userId, "admin");
      if (r.status !== "agendada" || !isSessionInFuture(r.session_date, r.start_time)) {
        throw new AccessError(
          "dados_invalidos",
          "Só dá para responder sessões agendadas que ainda não começaram.",
        );
      }
      links.push({
        linkId: l.id,
        childId: l.child_id as string,
        clinicId: l.clinic_id as string,
        patientId: l.patient_id as string,
      });
    }

    const nowIso = new Date().toISOString();
    for (const r of rows) {
      const patch: Record<string, unknown> = {
        family_confirmation: input.answer,
        family_confirmed_at: input.answer === "pendente" ? null : nowIso,
        family_note: input.answer === "pendente" ? null : (input.note ?? null),
      };
      if (input.answer === "nao_vai") {
        // Aviso da família; quem marca a falta (status) é a clínica.
        patch.absence_notified_by = "familia";
        patch.absence_notified_at = nowIso;
        patch.absence_reason_code = input.absenceReason;
      } else if (r.absence_notified_by === "familia") {
        // Família mudou de ideia: desfaz o aviso de ausência que ela mesma deu.
        patch.absence_notified_by = null;
        patch.absence_notified_at = null;
        patch.absence_reason_code = null;
      }
      const { error: uErr } = await db
        .from("clinic_sessions")
        .update(patch)
        .eq("id", r.id)
        .eq("clinic_id", r.clinic_id)
        .eq("status", "agendada");
      if (uErr) throw uErr;
    }

    await logClinicEvent(userId, "clinic_family_confirmation", {
      session_ids: ids.join(","),
      answer: input.answer,
      absence_reason_code: input.answer === "nao_vai" ? (input.absenceReason ?? null) : null,
      count: ids.length,
    });

    const { data: fresh, error: fErr } = await db
      .from("clinic_sessions")
      .select(FAMILY_SESSION_COLUMNS)
      .in("id", ids);
    if (fErr) throw fErr;
    return ok(await toFamilySessions((fresh ?? []) as SessionRow[], links));
  });
}
