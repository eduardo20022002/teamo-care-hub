// ─── Agenda da clínica · fatia 1 (R4 · parte A) ──────────────────────────────
// Server-only. Funções puras (userId, input) => Promise<Result<T>>; as
// ServerFns em src/lib/clinic-agenda-f1.functions.ts só repassam o userId do
// middleware. Usa service_role (db): a autorização é feita aqui, via
// access.server.ts, e toda leitura/escrita filtra por clinic_id.
//
// Regras de agenda:
//  - Conflito por SOBREPOSIÇÃO de intervalo [início, início + duração) para o
//    mesmo profissional, a mesma sala ou a mesma criança (sessões não
//    canceladas). O banco só barra o mesmo início (índices *_slot_uq, erro
//    23505); a sobreposição parcial é checada aqui e devolve sugestão.
//  - status_changed_by é passado explicitamente: com service_role, auth.uid()
//    é nulo no gatilho clinic_sessions_track_status.
//  - Datas de calendário são "AAAA-MM-DD" locais (src/lib/date.ts).
//  - Logs e auditoria só com IDs e códigos.
import type { z } from "zod";
import {
  AccessError,
  CLINICAL_TEAM_ROLES,
  assertClinicRole,
  assertSessionAccess,
  db,
  fail,
  logClinicEvent,
  ok,
  run,
} from "@/server/clinic/access.server";
import { resolveCoverageForSession } from "@/server/clinic/coverage.server";
import { isSessionInFuture } from "@/server/clinic/family.service";
import { addDaysISO, todayISODate } from "@/lib/date";
import { insuranceErrorMessage } from "@/lib/clinic-insurance.rules";
import type {
  AbsenceReason,
  AttendanceInput,
  ClinicRole,
  ClinicSessionView,
  CoverageStatus,
  FamilyConfirmation,
  Result,
  ScheduleInput,
  SessionLocation,
  SessionStatus,
  SessionType,
  SlotConflict,
  Specialty,
  StatusHistoryEntry,
  cancelSessionInput,
  listSessionsInput,
  replacementInput,
  rescheduleInput,
} from "@/types/fatia1";

export type ListSessionsInput = z.infer<typeof listSessionsInput>;
export type RescheduleInput = z.infer<typeof rescheduleInput>;
export type CancelSessionInput = z.infer<typeof cancelSessionInput>;
export type ReplacementInput = z.infer<typeof replacementInput>;
export interface SessionHistoryInput {
  clinicId: string;
  sessionId: string;
}

const STAFF_ROLES: ClinicRole[] = ["coordinator", "receptionist"];
const READ_ALL_ROLES: ClinicRole[] = ["coordinator", "receptionist", "billing"];
/** Quem pode ser o profissional da sessão. */
const ATTENDING_ROLES: ClinicRole[] = ["therapist", "at", "supervisor", "coordinator"];
const CANCELLED: SessionStatus[] = ["cancelada_clinica", "cancelada_terapeuta"];
const NOT_CANCELLED_FILTER = `(${CANCELLED.join(",")})`;
const DEFAULT_DURATION = 60;
/** Último horário de término considerado na sugestão de horário livre. */
const DAY_END_MIN = 20 * 60;
const SUGGESTION_STEP_MIN = 15;

// ─── Utilitários de horário ──────────────────────────────────────────────────
const toMin = (t: string): number => {
  const [h, m] = t.split(":");
  return Number(h) * 60 + Number(m);
};
const fromMin = (m: number): string =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const hhmmOf = (t: string): string => t.slice(0, 5);
/** 1 = segunda ... 7 = domingo (ISO), calculado sobre a data civil. */
function isoWeekday(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0 = domingo
  return wd === 0 ? 7 : wd;
}
/** clinic_recurring_schedules.day_of_week usa 0-6 com 0 = domingo (getDay do JS, Edge Function legada). */
const toDbDayOfWeek = (isoWd: number): number => isoWd % 7;
const brDate = (date: string): string => `${date.slice(8, 10)}/${date.slice(5, 7)}`;
function daysBetween(a: string, b: string): number {
  const [ya, ma, da] = a.split("-").map(Number);
  const [yb, mb, dbb] = b.split("-").map(Number);
  return Math.round((Date.UTC(yb, mb - 1, dbb) - Date.UTC(ya, ma - 1, da)) / 86_400_000);
}
const isPgUniqueViolation = (e: unknown): boolean =>
  (e as { code?: string } | null)?.code === "23505";

/** Datas geradas: sem weekdays = só startsOn; senão, cada dia dos `weeks` x 7 dias a partir de startsOn cujo dia da semana está na lista. */
export function generateDates(startsOn: string, weekdays: number[], weeks: number): string[] {
  if (weekdays.length === 0) return [startsOn];
  const set = new Set(weekdays);
  const out: string[] = [];
  for (let i = 0; i < weeks * 7; i++) {
    const d = addDaysISO(startsOn, i);
    if (set.has(isoWeekday(d))) out.push(d);
  }
  return out;
}

// ─── Linhas do banco ─────────────────────────────────────────────────────────
interface SessionRow {
  id: string;
  clinic_id: string;
  recurring_schedule_id: string | null;
  therapist_user_id: string;
  room_id: string | null;
  patient_id: string | null;
  patient_name: string;
  session_date: string;
  start_time: string;
  duration_minutes: number | null;
  session_type: SessionType | null;
  status: SessionStatus;
  location: SessionLocation;
  location_note: string | null;
  specialty: Specialty | null;
  coverage_status: CoverageStatus;
  coverage_note: string | null;
  coverage_decided_by: string | null;
  coverage_decided_at: string | null;
  private_agreed_guardian_id: string | null;
  private_agreed_at: string | null;
  absence_reason_code: AbsenceReason | null;
  absence_reason_text: string | null;
  replacement_of_session_id: string | null;
  replacement_deadline: string | null;
  insurance_authorization_id: string | null;
  family_confirmation: FamilyConfirmation | null;
  family_note: string | null;
  family_confirmed_at: string | null;
}

async function namesByUserId(ids: string[]): Promise<Map<string, string>> {
  const uniq = [...new Set(ids.filter(Boolean))];
  if (uniq.length === 0) return new Map();
  const { data, error } = await db.from("profiles").select("id, full_name").in("id", uniq);
  if (error) throw error;
  const out = new Map(
    ((data ?? []) as { id: string; full_name: string | null }[]).map((p) => [
      p.id,
      p.full_name?.trim() ?? "",
    ]),
  );
  // profiles.full_name pode estar vazio (conta criada por convite/seed); cai para o
  // full_name dos metadados do Auth. Nunca usa o e-mail como nome.
  const missing = uniq.filter((id) => !out.get(id)).slice(0, 50);
  await Promise.all(
    missing.map(async (id) => {
      const { data: u } = await db.auth.admin.getUserById(id);
      const meta = (u?.user?.user_metadata ?? {}) as { full_name?: unknown };
      out.set(id, typeof meta.full_name === "string" ? meta.full_name.trim() : "");
    }),
  );
  return out;
}

async function toViews(rows: SessionRow[]): Promise<ClinicSessionView[]> {
  if (rows.length === 0) return [];
  const therapistNames = await namesByUserId(rows.map((r) => r.therapist_user_id));
  const roomIds = [...new Set(rows.map((r) => r.room_id).filter((x): x is string => !!x))];
  const patientIds = [...new Set(rows.map((r) => r.patient_id).filter((x): x is string => !!x))];
  const roomNames = new Map<string, string>();
  if (roomIds.length) {
    const { data, error } = await db.from("clinic_rooms").select("id, name").in("id", roomIds);
    if (error) throw error;
    for (const r of (data ?? []) as { id: string; name: string }[]) roomNames.set(r.id, r.name);
  }
  const patientNames = new Map<string, string>();
  if (patientIds.length) {
    const { data, error } = await db
      .from("patient_profiles")
      .select("id, child_full_name")
      .in("id", patientIds);
    if (error) throw error;
    for (const p of (data ?? []) as { id: string; child_full_name: string | null }[])
      patientNames.set(p.id, p.child_full_name ?? "");
  }
  const overdueBefore = addDaysISO(todayISODate(), -7);
  return rows.map((r) => ({
    id: r.id,
    clinicId: r.clinic_id,
    patientId: r.patient_id,
    patientName: (r.patient_id && patientNames.get(r.patient_id)) || r.patient_name,
    therapistUserId: r.therapist_user_id,
    therapistName: therapistNames.get(r.therapist_user_id) ?? "",
    specialty: r.specialty,
    date: r.session_date,
    startTime: hhmmOf(r.start_time),
    durationMinutes: r.duration_minutes,
    sessionType: (r.session_type ?? "terapeutica") as SessionType,
    location: r.location,
    roomId: r.room_id,
    roomName: r.room_id ? (roomNames.get(r.room_id) ?? null) : null,
    status: r.status,
    absenceReason: r.absence_reason_code,
    absenceReasonText: r.absence_reason_text,
    replacementOfSessionId: r.replacement_of_session_id,
    replacementDeadline: r.replacement_deadline,
    coverageStatus: r.coverage_status,
    coverageNote: r.coverage_note,
    insuranceAuthorizationId: r.insurance_authorization_id,
    familyConfirmation: (r.family_confirmation ?? "pendente") as FamilyConfirmation,
    familyNote: r.family_note,
    familyConfirmedAt: r.family_confirmed_at,
    recurringScheduleId: r.recurring_schedule_id,
    attendanceOverdue: r.status === "agendada" && r.session_date < overdueBefore,
  }));
}

async function loadSessionView(clinicId: string, sessionId: string): Promise<ClinicSessionView> {
  const { data, error } = await db
    .from("clinic_sessions")
    .select("*")
    .eq("id", sessionId)
    .eq("clinic_id", clinicId)
    .single();
  if (error) throw error;
  return (await toViews([data as SessionRow]))[0];
}

// ─── Validações de referência ────────────────────────────────────────────────
async function loadPatient(
  clinicId: string,
  patientId: string,
): Promise<{ id: string; name: string }> {
  const { data, error } = await db
    .from("patient_profiles")
    .select("id, child_full_name, archived_at")
    .eq("id", patientId)
    .eq("clinic_id", clinicId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new AccessError("nao_encontrado", "Paciente não encontrado.");
  if (data.archived_at)
    throw new AccessError(
      "dados_invalidos",
      "Este paciente está arquivado. Reative o cadastro antes de agendar.",
    );
  return { id: data.id, name: data.child_full_name ?? "" };
}

async function assertAttendingMember(clinicId: string, userId: string): Promise<void> {
  const { data, error } = await db
    .from("clinic_members")
    .select("role, joined_at, archived_at")
    .eq("clinic_id", clinicId)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  if (
    !data ||
    !data.joined_at ||
    data.archived_at ||
    !ATTENDING_ROLES.includes(data.role as ClinicRole)
  ) {
    throw new AccessError(
      "dados_invalidos",
      "Este profissional não faz parte da equipe ativa da clínica.",
    );
  }
}

async function assertRoom(clinicId: string, roomId: string): Promise<void> {
  const { data, error } = await db
    .from("clinic_rooms")
    .select("id, active")
    .eq("id", roomId)
    .eq("clinic_id", clinicId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new AccessError("nao_encontrado", "Sala não encontrada.");
  if (data.active === false) throw new AccessError("dados_invalidos", "Esta sala está desativada.");
}

function assertRoomForLocation(location: SessionLocation, roomId: string | null): void {
  if (location === "clinica" && !roomId)
    throw new AccessError("dados_invalidos", "Escolha a sala.");
}

// ─── Conflito por sobreposição ───────────────────────────────────────────────
interface Slot {
  date: string;
  startMin: number;
  duration: number;
  therapistUserId: string;
  roomId: string | null;
  patientId: string | null;
}
interface BusyRow {
  id: string;
  clinic_id: string;
  session_date: string;
  start_time: string;
  duration_minutes: number | null;
  therapist_user_id: string;
  room_id: string | null;
  patient_id: string | null;
}

/** Sessões ativas que podem colidir com os slots (mesmo profissional, sala ou criança nas datas). */
async function loadBusy(clinicId: string, slots: Slot[], excludeIds: string[]): Promise<BusyRow[]> {
  if (slots.length === 0) return [];
  const dates = [...new Set(slots.map((s) => s.date))];
  const therapists = [...new Set(slots.map((s) => s.therapistUserId))];
  const rooms = [...new Set(slots.map((s) => s.roomId).filter((x): x is string => !!x))];
  const patients = [...new Set(slots.map((s) => s.patientId).filter((x): x is string => !!x))];
  const or = [`therapist_user_id.in.(${therapists.join(",")})`];
  if (rooms.length) or.push(`room_id.in.(${rooms.join(",")})`);
  if (patients.length) or.push(`patient_id.in.(${patients.join(",")})`);
  // O profissional é checado em todas as clínicas (o índice único do banco também é global);
  // sala e criança são da clínica, então o filtro de clinic_id fica no teste abaixo.
  const { data, error } = await db
    .from("clinic_sessions")
    .select(
      "id, clinic_id, session_date, start_time, duration_minutes, therapist_user_id, room_id, patient_id",
    )
    .in("session_date", dates)
    .not("status", "in", NOT_CANCELLED_FILTER)
    .or(or.join(","));
  if (error) throw error;
  const exclude = new Set(excludeIds);
  return ((data ?? []) as BusyRow[]).filter((r) => !exclude.has(r.id));
}

function overlaps(aStart: number, aDur: number, bStart: number, bDur: number): boolean {
  return aStart < bStart + bDur && bStart < aStart + aDur;
}

function conflictKind(slot: Slot, busy: BusyRow[], clinicId: string): SlotConflict["kind"] | null {
  let room = false;
  let child = false;
  for (const b of busy) {
    if (b.session_date !== slot.date) continue;
    if (
      !overlaps(
        slot.startMin,
        slot.duration,
        toMin(b.start_time),
        b.duration_minutes ?? DEFAULT_DURATION,
      )
    )
      continue;
    if (b.therapist_user_id === slot.therapistUserId) return "terapeuta";
    if (b.clinic_id !== clinicId) continue;
    if (slot.roomId && b.room_id === slot.roomId) room = true;
    if (slot.patientId && b.patient_id === slot.patientId) child = true;
  }
  return room ? "sala" : child ? "crianca" : null;
}

const CONFLICT_MESSAGE: Record<SlotConflict["kind"], string> = {
  terapeuta: "O profissional já tem atendimento que ocupa este horário",
  sala: "A sala já está ocupada neste horário",
  crianca: "A criança já tem outra sessão que ocupa este horário",
};

/**
 * Checa todos os slots (e também colisões entre eles). Devolve o primeiro
 * conflito com sugestão do próximo início livre no mesmo dia (passos de
 * 15 min, terminando até 20:00), ou null.
 */
async function findConflict(
  clinicId: string,
  slots: Slot[],
  excludeIds: string[] = [],
): Promise<SlotConflict | null> {
  const busy = await loadBusy(clinicId, slots, excludeIds);
  // Slots do próprio lote entram como "ocupados" para os seguintes.
  const accepted: BusyRow[] = [];
  for (const slot of slots) {
    const pool = busy.concat(accepted);
    const kind = conflictKind(slot, pool, clinicId);
    if (kind) {
      let suggestion: SlotConflict["suggestion"] = null;
      for (
        let t = slot.startMin + SUGGESTION_STEP_MIN;
        t + slot.duration <= DAY_END_MIN;
        t += SUGGESTION_STEP_MIN
      ) {
        if (!conflictKind({ ...slot, startMin: t }, pool, clinicId)) {
          suggestion = { date: slot.date, startTime: fromMin(t) };
          break;
        }
      }
      return { kind, date: slot.date, startTime: fromMin(slot.startMin), suggestion };
    }
    accepted.push({
      id: `novo-${accepted.length}`,
      clinic_id: clinicId,
      session_date: slot.date,
      start_time: fromMin(slot.startMin),
      duration_minutes: slot.duration,
      therapist_user_id: slot.therapistUserId,
      room_id: slot.roomId,
      patient_id: slot.patientId,
    });
  }
  return null;
}

function conflictResult<T>(conflict: SlotConflict): Result<T> {
  const tail = conflict.suggestion
    ? ` Próximo horário livre: ${conflict.suggestion.startTime}.`
    : " Não há horário livre até as 20:00 neste dia.";
  return fail<T>(
    "conflito_horario",
    `${CONFLICT_MESSAGE[conflict.kind]} (${brDate(conflict.date)} às ${conflict.startTime}).${tail}`,
    {
      conflict,
    },
  );
}

/** Corrida: o banco barrou (23505) depois da checagem. Refaz a checagem para dizer qual conflito. */
async function raceConflict<T>(
  clinicId: string,
  slots: Slot[],
  excludeIds: string[],
): Promise<Result<T>> {
  const again = await findConflict(clinicId, slots, excludeIds);
  if (again) return conflictResult<T>(again);
  // Sem conflito ativo: é a restrição legada UNIQUE(clinic_id, therapist_user_id,
  // session_date, start_time), que conta também sessões canceladas.
  const first = slots[0];
  return fail<T>(
    "conflito_horario",
    "Este profissional já teve uma sessão cancelada exatamente neste início. Escolha outro horário (por exemplo, 5 minutos depois).",
    {
      conflict: {
        kind: "terapeuta",
        date: first.date,
        startTime: fromMin(first.startMin),
        suggestion: null,
      },
    },
  );
}

// ─── listSessions ────────────────────────────────────────────────────────────
export function listSessions(
  userId: string,
  input: ListSessionsInput,
): Promise<Result<ClinicSessionView[]>> {
  return run(async () => {
    const role = await assertClinicRole(input.clinicId, userId, [
      ...READ_ALL_ROLES,
      ...CLINICAL_TEAM_ROLES,
    ]);
    if (input.to < input.from)
      return fail("dados_invalidos", "O fim do período vem antes do início.");

    let q = db
      .from("clinic_sessions")
      .select("*")
      .eq("clinic_id", input.clinicId)
      .gte("session_date", input.from)
      .lte("session_date", input.to);
    if (input.therapistUserId) q = q.eq("therapist_user_id", input.therapistUserId);
    if (input.patientId) q = q.eq("patient_id", input.patientId);
    if (input.roomId) q = q.eq("room_id", input.roomId);

    if (!READ_ALL_ROLES.includes(role)) {
      // Equipe clínica: as próprias sessões e as dos pacientes da sua equipe ativa.
      const today = todayISODate();
      const { data: team, error: teamErr } = await db
        .from("patient_care_team")
        .select("patient_id, starts_on, ends_on")
        .eq("clinic_id", input.clinicId)
        .eq("member_user_id", userId);
      if (teamErr) throw teamErr;
      const patientIds = [
        ...new Set(
          ((team ?? []) as { patient_id: string; starts_on: string; ends_on: string | null }[])
            .filter((t) => t.starts_on <= today && (t.ends_on === null || t.ends_on >= today))
            .map((t) => t.patient_id),
        ),
      ];
      q = patientIds.length
        ? q.or(`therapist_user_id.eq.${userId},patient_id.in.(${patientIds.join(",")})`)
        : q.eq("therapist_user_id", userId);
    }

    const { data, error } = await q.order("session_date").order("start_time");
    if (error) throw error;
    return ok(await toViews((data ?? []) as SessionRow[]));
  });
}

// ─── scheduleSessions ────────────────────────────────────────────────────────
export function scheduleSessions(
  userId: string,
  input: ScheduleInput,
): Promise<Result<{ created: number; recurringScheduleId: string | null }>> {
  return run(async () => {
    type Out = { created: number; recurringScheduleId: string | null };
    await assertClinicRole(input.clinicId, userId, STAFF_ROLES);
    const roomId = input.roomId ?? null;
    assertRoomForLocation(input.location, roomId);
    const patient = await loadPatient(input.clinicId, input.patientId);
    await assertAttendingMember(input.clinicId, input.therapistUserId);
    if (roomId) await assertRoom(input.clinicId, roomId);

    const weekdays = [...new Set(input.weekdays)].sort((a, b) => a - b);
    const dates = generateDates(input.startsOn, weekdays, input.weeks);
    if (dates.length === 0)
      return fail<Out>("dados_invalidos", "Nenhuma data gerada para os dias escolhidos.");

    // Cobertura (A5/A15).
    const nowIso = new Date().toISOString();
    const coverageByDate = new Map<string, Record<string, unknown>>();
    if (input.coverage.status === "auto") {
      for (const d of dates) {
        const res = await resolveCoverageForSession(
          input.clinicId,
          input.patientId,
          input.specialty,
          d,
        );
        if (!res) {
          coverageByDate.set(d, { coverage_status: "nao_verificada" });
        } else if (res.status === "coberta" || res.status === "pendente_autorizacao") {
          coverageByDate.set(d, {
            coverage_status: res.status,
            insurance_authorization_id: res.authorizationId,
          });
        } else {
          return fail<Out>(
            "dados_invalidos",
            `Sem saldo ou autorização válida em ${brDate(d)}. Escolha "sem cobertura" com motivo ou "particular" com o aceite do responsável.`,
          );
        }
      }
    } else if (input.coverage.status === "sem_cobertura") {
      for (const d of dates) {
        coverageByDate.set(d, {
          coverage_status: "sem_cobertura",
          coverage_note: input.coverage.reason,
          coverage_decided_by: userId,
          coverage_decided_at: nowIso,
        });
      }
    } else {
      const { data: g, error: gErr } = await db
        .from("patient_guardians")
        .select("id")
        .eq("id", input.coverage.agreedGuardianId)
        .eq("patient_id", input.patientId)
        .eq("clinic_id", input.clinicId)
        .eq("is_financial_guardian", true) // R4-D2: só o responsável financeiro
        .is("archived_at", null)
        .maybeSingle();
      if (gErr) throw gErr;
      if (!g)
        return fail<Out>(
          "aceite_particular_obrigatorio",
          "Escolha o responsável financeiro deste paciente para registrar o aceite do particular.",
        );
      for (const d of dates) {
        // R4-D2: a sessão nasce "não verificada" e só vira particular pelo
        // registro do aceite no banco (record_private_session_agreement), que
        // recusa se o plano cobre e guarda quem aceitou, quando, canal e motivo.
        coverageByDate.set(d, { coverage_status: "nao_verificada" });
      }
    }

    const startMin = toMin(input.startTime);
    const slots: Slot[] = dates.map((date) => ({
      date,
      startMin,
      duration: input.durationMinutes,
      therapistUserId: input.therapistUserId,
      roomId,
      patientId: input.patientId,
    }));
    const conflict = await findConflict(input.clinicId, slots);
    if (conflict) return conflictResult<Out>(conflict);

    // Recorrência: uma linha por dia da semana (day_of_week 0-6, 0 = domingo).
    const scheduleByWeekday = new Map<number, string>();
    if (weekdays.length) {
      const rows = weekdays.map((wd) => {
        const mine = dates.filter((d) => isoWeekday(d) === wd);
        return {
          clinic_id: input.clinicId,
          therapist_user_id: input.therapistUserId,
          room_id: roomId,
          patient_id: input.patientId,
          patient_name: patient.name,
          day_of_week: toDbDayOfWeek(wd),
          start_time: input.startTime,
          duration_minutes: input.durationMinutes,
          session_type: input.sessionType,
          starts_on: mine[0] ?? input.startsOn,
          ends_on: mine[mine.length - 1] ?? null,
          location: input.location,
          location_note: input.locationNote ?? null,
          specialty: input.specialty,
          created_by: userId,
          active: true,
        };
      });
      const { data: created, error } = await db
        .from("clinic_recurring_schedules")
        .insert(rows)
        .select("id, day_of_week");
      if (error) throw error;
      for (const r of (created ?? []) as { id: string; day_of_week: number }[]) {
        scheduleByWeekday.set(r.day_of_week === 0 ? 7 : r.day_of_week, r.id);
      }
    }

    const sessionRows = dates.map((date) => ({
      clinic_id: input.clinicId,
      recurring_schedule_id: scheduleByWeekday.get(isoWeekday(date)) ?? null,
      therapist_user_id: input.therapistUserId,
      room_id: roomId,
      patient_id: input.patientId,
      patient_name: patient.name,
      session_date: date,
      start_time: input.startTime,
      duration_minutes: input.durationMinutes,
      session_type: input.sessionType,
      status: "agendada",
      location: input.location,
      location_note: input.locationNote ?? null,
      specialty: input.specialty,
      created_by: userId,
      status_changed_by: userId,
      ...coverageByDate.get(date),
    }));
    const { data: inserted, error: insErr } = await db
      .from("clinic_sessions")
      .insert(sessionRows)
      .select("id");
    if (insErr) {
      const ids = [...scheduleByWeekday.values()];
      if (ids.length)
        await db
          .from("clinic_recurring_schedules")
          .delete()
          .in("id", ids)
          .eq("clinic_id", input.clinicId);
      if (isPgUniqueViolation(insErr)) return raceConflict<Out>(input.clinicId, slots, []);
      throw insErr;
    }

    if (input.coverage.status === "particular") {
      const ids = ((inserted ?? []) as { id: string }[]).map((r) => r.id);
      const { error: agreeErr } = await db.rpc("record_private_session_agreement", {
        p_clinic_id: input.clinicId,
        p_session_ids: ids,
        p_guardian_id: input.coverage.agreedGuardianId,
        p_agreed_at: input.coverage.agreedAt ?? nowIso,
        p_channel: input.coverage.channel,
        p_reason: input.coverage.reason,
        p_recorded_by: userId,
      });
      if (agreeErr) {
        // Sem aceite válido, nada fica agendado (o banco não gravou o aceite).
        if (ids.length)
          await db.from("clinic_sessions").delete().in("id", ids).eq("clinic_id", input.clinicId);
        const schedIds = [...scheduleByWeekday.values()];
        if (schedIds.length)
          await db
            .from("clinic_recurring_schedules")
            .delete()
            .in("id", schedIds)
            .eq("clinic_id", input.clinicId);
        return fail<Out>("aceite_particular_obrigatorio", insuranceErrorMessage(agreeErr));
      }
    }

    const recurringScheduleId = weekdays.length
      ? (scheduleByWeekday.get(weekdays[0]) ?? null)
      : null;
    if (input.coverage.status === "sem_cobertura" || input.coverage.status === "particular") {
      await logClinicEvent(userId, "clinic_session_scheduled_without_coverage", {
        clinic_id: input.clinicId,
        patient_id: input.patientId,
        coverage_status: input.coverage.status,
        guardian_id:
          input.coverage.status === "particular" ? input.coverage.agreedGuardianId : null,
        recurring_schedule_id: recurringScheduleId,
        sessions: (inserted ?? []).length,
      });
    }
    return ok({ created: (inserted ?? []).length, recurringScheduleId });
  });
}

/** Sessões alvo de "esta" ou "esta e as próximas agendadas da mesma recorrência". */
async function targetSessions(
  clinicId: string,
  session: SessionRow,
  scope: "esta" | "todas_as_proximas",
): Promise<SessionRow[]> {
  if (scope === "esta" || !session.recurring_schedule_id) return [session];
  const { data, error } = await db
    .from("clinic_sessions")
    .select("*")
    .eq("clinic_id", clinicId)
    .eq("recurring_schedule_id", session.recurring_schedule_id)
    .eq("status", "agendada")
    .gte("session_date", session.session_date)
    .order("session_date")
    .order("start_time");
  if (error) throw error;
  const rows = (data ?? []) as SessionRow[];
  return rows.some((r) => r.id === session.id) ? rows : [session, ...rows];
}

// ─── rescheduleSession ───────────────────────────────────────────────────────
export function rescheduleSession(
  userId: string,
  input: RescheduleInput,
): Promise<Result<{ updated: number }>> {
  return run(async () => {
    type Out = { updated: number };
    const { session: raw } = await assertSessionAccess(
      input.clinicId,
      input.sessionId,
      userId,
      "agenda",
    );
    const session = raw as unknown as SessionRow;
    if (session.status !== "agendada")
      return fail<Out>("dados_invalidos", "Só dá para remarcar uma sessão agendada.");
    const changes =
      input.date ||
      input.startTime ||
      input.therapistUserId ||
      input.roomId !== undefined ||
      input.location;
    if (!changes) return fail<Out>("dados_invalidos", "Informe o que muda na sessão.");

    if (input.therapistUserId) await assertAttendingMember(input.clinicId, input.therapistUserId);
    if (input.roomId) await assertRoom(input.clinicId, input.roomId);

    const targets = await targetSessions(input.clinicId, session, input.scope);
    const shiftDays = input.date ? daysBetween(session.session_date, input.date) : 0;
    const planned = targets.map((t) => {
      const location = input.location ?? t.location;
      const roomId = input.roomId !== undefined ? input.roomId : t.room_id;
      assertRoomForLocation(location, roomId);
      return {
        row: t,
        date: shiftDays ? addDaysISO(t.session_date, shiftDays) : t.session_date,
        startTime: input.startTime ?? hhmmOf(t.start_time),
        therapistUserId: input.therapistUserId ?? t.therapist_user_id,
        roomId,
        location,
      };
    });

    const slots: Slot[] = planned.map((p) => ({
      date: p.date,
      startMin: toMin(p.startTime),
      duration: p.row.duration_minutes ?? DEFAULT_DURATION,
      therapistUserId: p.therapistUserId,
      roomId: p.roomId,
      patientId: p.row.patient_id,
    }));
    const excludeIds = targets.map((t) => t.id);
    const conflict = await findConflict(input.clinicId, slots, excludeIds);
    if (conflict) return conflictResult<Out>(conflict);

    let updated = 0;
    for (const p of planned) {
      const { error } = await db
        .from("clinic_sessions")
        .update({
          session_date: p.date,
          start_time: p.startTime,
          therapist_user_id: p.therapistUserId,
          room_id: p.roomId,
          location: p.location,
        })
        .eq("id", p.row.id)
        .eq("clinic_id", input.clinicId)
        .eq("status", "agendada");
      if (error) {
        if (isPgUniqueViolation(error)) return raceConflict<Out>(input.clinicId, slots, excludeIds);
        throw error;
      }
      updated++;
    }

    // "Todas as próximas": a regra da recorrência passa a valer com os novos dados.
    if (input.scope === "todas_as_proximas" && session.recurring_schedule_id) {
      const first = planned[0];
      const patch: Record<string, unknown> = {
        start_time: first.startTime,
        therapist_user_id: first.therapistUserId,
        room_id: first.roomId,
        location: first.location,
      };
      if (shiftDays) patch.day_of_week = toDbDayOfWeek(isoWeekday(first.date));
      const { error } = await db
        .from("clinic_recurring_schedules")
        .update(patch)
        .eq("id", session.recurring_schedule_id)
        .eq("clinic_id", input.clinicId);
      if (error)
        console.error("[clinic] falha ao atualizar recorrência", session.recurring_schedule_id);
    }
    return ok({ updated });
  });
}

// ─── cancelSession ───────────────────────────────────────────────────────────
export function cancelSession(
  userId: string,
  input: CancelSessionInput,
): Promise<Result<{ cancelled: number }>> {
  return run(async () => {
    type Out = { cancelled: number };
    const { session: raw } = await assertSessionAccess(
      input.clinicId,
      input.sessionId,
      userId,
      "agenda",
    );
    const session = raw as unknown as SessionRow;
    if (session.status !== "agendada")
      return fail<Out>("dados_invalidos", "Só dá para cancelar uma sessão agendada.");
    const targets = await targetSessions(input.clinicId, session, input.scope);
    const status: SessionStatus =
      input.by === "clinica" ? "cancelada_clinica" : "cancelada_terapeuta";
    const { data, error } = await db
      .from("clinic_sessions")
      .update({
        status,
        absence_reason_code: input.reason,
        absence_reason_text: input.reasonText ?? null,
        status_change_reason: input.reasonText ?? null,
        status_changed_by: userId,
      })
      .in(
        "id",
        targets.map((t) => t.id),
      )
      .eq("clinic_id", input.clinicId)
      .eq("status", "agendada")
      .select("id");
    if (error) throw error;

    if (input.scope === "todas_as_proximas" && session.recurring_schedule_id) {
      const { error: recErr } = await db
        .from("clinic_recurring_schedules")
        .update({ active: false, ends_on: addDaysISO(session.session_date, -1) })
        .eq("id", session.recurring_schedule_id)
        .eq("clinic_id", input.clinicId);
      if (recErr)
        console.error("[clinic] falha ao encerrar recorrência", session.recurring_schedule_id);
    }
    return ok({ cancelled: (data ?? []).length });
  });
}

// ─── markAttendance ──────────────────────────────────────────────────────────
const ATTENDANCE_STATUSES: SessionStatus[] = [
  "realizada",
  "falta_justificada",
  "falta_nao_justificada",
];
/** Doc 65 P-02 / doc 66 N-02: a tela mostra esta frase como veio do servidor. */
export const FUTURE_ATTENDANCE_MESSAGE =
  "Esta sessão ainda não aconteceu. Marque a presença no dia, depois do horário de início.";

export function markAttendance(
  userId: string,
  input: AttendanceInput,
): Promise<Result<ClinicSessionView>> {
  return run(async () => {
    const { role, session: raw } = await assertSessionAccess(
      input.clinicId,
      input.sessionId,
      userId,
      "presenca",
    );
    const session = raw as unknown as SessionRow;
    const isFalta =
      input.status === "falta_justificada" || input.status === "falta_nao_justificada";
    if (isFalta && !input.absenceReason)
      return fail(
        "motivo_obrigatorio",
        "Escolha o tipo de falta (avisou ou não avisou) e o motivo.",
      );
    // Doc 65 P-02: presença (e falta sem aviso) só depois do horário da sessão.
    // Falta avisada pode ser registrada antes (a família avisou com antecedência).
    if (
      (input.status === "realizada" || input.status === "falta_nao_justificada") &&
      isSessionInFuture(session.session_date, session.start_time)
    ) {
      return fail("dados_invalidos", FUTURE_ATTENDANCE_MESSAGE);
    }
    if (CANCELLED.includes(input.status) && !STAFF_ROLES.includes(role)) {
      return fail("sem_acesso", "Cancelamento é feito pela coordenação ou pela recepção.");
    }
    let changeReason = input.changeReason?.trim() || null;
    const isCorrection = session.status !== "agendada" && input.status !== session.status;
    // "Desfazer" da tela (10 s): voltar para agendada sem pedir motivo só para
    // quem marcou e só no primeiro minuto; fica no histórico como desfeito.
    const raw2 = raw as unknown as { status_changed_by?: string | null; status_changed_at?: string | null };
    if (
      isCorrection &&
      !changeReason &&
      input.status === "agendada" &&
      raw2.status_changed_by === userId &&
      raw2.status_changed_at &&
      Date.now() - new Date(raw2.status_changed_at).getTime() < 60_000
    ) {
      changeReason = "Desfeito logo após marcar";
    }
    if (isCorrection && !changeReason) {
      return fail("motivo_obrigatorio", "Conte por que a marcação está sendo corrigida.");
    }
    if (
      input.actualStart &&
      input.actualEnd &&
      new Date(input.actualEnd) <= new Date(input.actualStart)
    ) {
      return fail("dados_invalidos", "O fim do atendimento precisa ser depois do início.");
    }

    const patch: Record<string, unknown> = {
      status: input.status,
      absence_reason_code: input.absenceReason ?? null,
      absence_reason_text: input.absenceReasonText ?? null,
      absence_notified_by: input.notifiedBy ?? null,
      absence_notified_at: input.notifiedAt ?? null,
      status_change_reason: changeReason,
      status_changed_by: userId,
      attendance_policy_id: null,
      replacement_deadline: null,
    };
    if (input.status === "realizada") {
      if (input.actualStart) patch.actual_start = input.actualStart;
      if (input.actualEnd) patch.actual_end = input.actualEnd;
    }
    if (isFalta) {
      const { data: policy, error: polErr } = await db
        .from("clinic_attendance_policies")
        .select("id, replacement_deadline_days, family_absence_grants_replacement")
        .eq("clinic_id", input.clinicId)
        .order("version", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (polErr) throw polErr;
      if (policy) {
        patch.attendance_policy_id = policy.id;
        if (input.status === "falta_justificada" && policy.family_absence_grants_replacement) {
          patch.replacement_deadline = addDaysISO(
            session.session_date,
            policy.replacement_deadline_days,
          );
        }
      }
    }

    const { error } = await db
      .from("clinic_sessions")
      .update(patch)
      .eq("id", session.id)
      .eq("clinic_id", input.clinicId);
    if (error) throw error;

    if (changeReason && isCorrection) {
      await logClinicEvent(userId, "clinic_attendance_corrected", {
        clinic_id: input.clinicId,
        session_id: session.id,
        from_status: session.status,
        to_status: input.status,
      });
    }
    return ok(await loadSessionView(input.clinicId, session.id));
  });
}

// ─── createReplacement ───────────────────────────────────────────────────────
const REPLACEABLE: SessionStatus[] = [
  "falta_justificada",
  "falta_nao_justificada",
  "cancelada_clinica",
  "cancelada_terapeuta",
];

export function createReplacement(
  userId: string,
  input: ReplacementInput,
): Promise<Result<ClinicSessionView>> {
  return run(async () => {
    const { session: raw } = await assertSessionAccess(
      input.clinicId,
      input.originalSessionId,
      userId,
      "agenda",
    );
    const original = raw as unknown as SessionRow;
    if (!REPLACEABLE.includes(original.status)) {
      return fail("dados_invalidos", "Reposição só para sessão com falta ou cancelada.");
    }
    if (!original.patient_id)
      return fail(
        "dados_invalidos",
        "Esta sessão antiga não está ligada a um paciente cadastrado.",
      );
    const roomId = input.roomId ?? null;
    assertRoomForLocation(input.location, roomId);
    await loadPatient(input.clinicId, original.patient_id);
    await assertAttendingMember(input.clinicId, input.therapistUserId);
    if (roomId) await assertRoom(input.clinicId, roomId);

    const { data: existing, error: exErr } = await db
      .from("clinic_sessions")
      .select("id")
      .eq("clinic_id", input.clinicId)
      .eq("replacement_of_session_id", original.id)
      .not("status", "in", NOT_CANCELLED_FILTER)
      .limit(1);
    if (exErr) throw exErr;
    if ((existing ?? []).length)
      return fail("dados_invalidos", "Esta sessão já tem uma reposição marcada.");

    const duration = original.duration_minutes ?? DEFAULT_DURATION;
    const slots: Slot[] = [
      {
        date: input.date,
        startMin: toMin(input.startTime),
        duration,
        therapistUserId: input.therapistUserId,
        roomId,
        patientId: original.patient_id,
      },
    ];
    const conflict = await findConflict(input.clinicId, slots);
    if (conflict) return conflictResult(conflict);

    const { data: created, error } = await db
      .from("clinic_sessions")
      .insert({
        clinic_id: input.clinicId,
        therapist_user_id: input.therapistUserId,
        room_id: roomId,
        patient_id: original.patient_id,
        patient_name: original.patient_name,
        session_date: input.date,
        start_time: input.startTime,
        duration_minutes: duration,
        session_type: "reposicao",
        status: "agendada",
        location: input.location,
        specialty: original.specialty,
        replacement_of_session_id: original.id,
        // R4-D2: reposição de particular nasce "não verificada" e herda o aceite
        // logo abaixo (o banco só aceita particular com aceite registrado).
        insurance_authorization_id:
          original.coverage_status === "particular" ? null : original.insurance_authorization_id,
        coverage_status:
          original.coverage_status === "particular" ? "nao_verificada" : original.coverage_status,
        coverage_note: original.coverage_status === "particular" ? null : original.coverage_note,
        coverage_decided_by: original.coverage_decided_by,
        coverage_decided_at: original.coverage_decided_at,
        created_by: userId,
        status_changed_by: userId,
      })
      .select("id")
      .single();
    if (error) {
      if (isPgUniqueViolation(error)) return raceConflict(input.clinicId, slots, []);
      throw error;
    }
    if (original.coverage_status === "particular" && original.private_agreed_guardian_id) {
      const { data: prevAgreement } = await db
        .from("session_private_agreements")
        .select("agreement_channel, agreed_at")
        .eq("session_id", original.id)
        .eq("clinic_id", input.clinicId)
        .order("recorded_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (prevAgreement) {
        // Se o plano passou a cobrir, o banco recusa e a reposição fica "não verificada".
        await db.rpc("record_private_session_agreement", {
          p_clinic_id: input.clinicId,
          p_session_ids: [created.id],
          p_guardian_id: original.private_agreed_guardian_id,
          p_agreed_at: prevAgreement.agreed_at,
          p_channel: prevAgreement.agreement_channel,
          p_reason: "Reposição de sessão particular",
          p_recorded_by: userId,
        });
      }
    }
    return ok(await loadSessionView(input.clinicId, created.id));
  });
}

// ─── getSessionHistory ───────────────────────────────────────────────────────
export function getSessionHistory(
  userId: string,
  input: SessionHistoryInput,
): Promise<Result<StatusHistoryEntry[]>> {
  return run(async () => {
    await assertSessionAccess(input.clinicId, input.sessionId, userId, "ler");
    const { data, error } = await db
      .from("clinic_session_status_history")
      .select("from_status, to_status, absence_reason_code, reason, changed_by, changed_at, id")
      .eq("session_id", input.sessionId)
      .eq("clinic_id", input.clinicId)
      .order("changed_at")
      .order("id");
    if (error) throw error;
    const rows = (data ?? []) as {
      from_status: SessionStatus | null;
      to_status: SessionStatus;
      absence_reason_code: AbsenceReason | null;
      reason: string | null;
      changed_by: string | null;
      changed_at: string;
    }[];
    const names = await namesByUserId(rows.map((r) => r.changed_by ?? ""));
    return ok(
      rows.map((r) => ({
        fromStatus: r.from_status,
        toStatus: r.to_status,
        absenceReason: r.absence_reason_code,
        reason: r.reason,
        changedByName: r.changed_by ? (names.get(r.changed_by) ?? null) : null,
        changedAt: r.changed_at,
      })),
    );
  });
}
