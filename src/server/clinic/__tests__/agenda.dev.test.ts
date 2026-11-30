// Integração da agenda da fatia 1 contra o banco de TESTES (TEAmo - Dev).
// Só roda com DEV_INTEGRATION=1 e SUPABASE_URL do projeto Dev; nunca em produção.
// Seed fictício "Clínica Girassol QA". As sessões criadas aqui usam um dia de
// 2027 sorteado por execução e são apagadas no fim.
//
// Rodar:
//   DEV_INTEGRATION=1 SUPABASE_URL="$TEAMO_DEV_SUPABASE_URL" \
//   SUPABASE_SERVICE_ROLE_KEY="$TEAMO_DEV_SUPABASE_SECRET_KEY" \
//   npx vitest run src/server/clinic/__tests__/agenda.dev.test.ts
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { attendanceInput, scheduleInput, type ScheduleInput } from "@/types/fatia1";
import { addDaysISO } from "@/lib/date";

const ENABLED =
  process.env.DEV_INTEGRATION === "1" &&
  (process.env.SUPABASE_URL ?? "").includes("lrbpuznfwqzhqudptnyj");

const CLINIC = "a0000000-0000-4000-b000-000000000001";
const ROOM = (n: number) => `b1000000-0000-4000-b000-00000000000${n}`;
const PATIENT = {
  davi: "b2000000-0000-4000-b000-000000000001",
  sofia: "b2000000-0000-4000-b000-000000000002",
  pedro: "b2000000-0000-4000-b000-000000000003",
  arthur: "b2000000-0000-4000-b000-000000000004",
};
const EMAILS = {
  renata: "girassol-renata@example.com",
  joice: "girassol-joice@example.com",
  claudia: "girassol-claudia@example.com",
  lucas: "girassol-lucas@example.com",
  bianca: "girassol-bianca@example.com",
  henrique: "girassol-henrique@example.com",
  marcos: "girassol-marcos@example.com",
  outra: "qa-coordenacao@example.com",
} as const;
type Who = keyof typeof EMAILS;

/** Segunda-feira sorteada entre 2027-03 e 2027-10 (sobra espaço para 2 semanas). */
function randomMonday2027(): string {
  const base = "2025-03-01"; // passado: presença só vale depois do horário (doc 65 P-02)
  const offset = Math.floor(Math.random() * 200); // até meados de setembro
  let d = addDaysISO(base, offset);
  const [y, m, day] = d.split("-").map(Number);
  const wd = new Date(Date.UTC(y, m - 1, day)).getUTCDay(); // 0 = domingo
  d = addDaysISO(d, (8 - wd) % 7);
  return d;
}

describe.skipIf(!ENABLED)("agenda fatia 1 · TEAmo - Dev", () => {
  // Import tardio: o cliente admin lê as variáveis na primeira chamada.
  let svc: typeof import("@/server/clinic/agenda.service");
  let db: (typeof import("@/server/clinic/access.server"))["db"];
  const U = {} as Record<Who, string>;
  const MON = randomMonday2027();
  const TUE = addDaysISO(MON, 1);
  const WED = addDaysISO(MON, 2);
  const LAST = addDaysISO(MON, 13);
  const startedAt = new Date().toISOString();
  const s: Record<string, string> = {}; // ids de sessões usadas entre os testes

  const sched = (over: Partial<ScheduleInput> & Record<string, unknown>): ScheduleInput =>
    scheduleInput.parse({
      clinicId: CLINIC,
      patientId: PATIENT.arthur,
      therapistUserId: U.lucas,
      specialty: "aba",
      location: "clinica",
      roomId: ROOM(1),
      durationMinutes: 50,
      startsOn: MON,
      startTime: "08:00",
      ...over,
    });

  async function findSession(
    therapist: string,
    date: string,
    time: string,
  ): Promise<Record<string, unknown>> {
    const { data, error } = await db
      .from("clinic_sessions")
      .select("*")
      .eq("clinic_id", CLINIC)
      .eq("therapist_user_id", therapist)
      .eq("session_date", date)
      .eq("start_time", `${time}:00`)
      .not("status", "in", "(cancelada_clinica,cancelada_terapeuta)")
      .single();
    if (error) throw error;
    return data;
  }

  beforeAll(async () => {
    svc = await import("@/server/clinic/agenda.service");
    db = (await import("@/server/clinic/access.server")).db;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const wanted = new Map<string, Who>(Object.entries(EMAILS).map(([k, v]) => [v, k as Who]));
    for (let page = 1; page <= 20 && Object.keys(U).length < wanted.size; page++) {
      const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 1000 });
      if (error) throw error;
      for (const u of data.users) {
        const k = u.email ? wanted.get(u.email.toLowerCase()) : undefined;
        if (k) U[k] = u.id;
      }
      if (data.users.length < 1000) break;
    }
    for (const k of Object.keys(EMAILS) as Who[])
      if (!U[k]) throw new Error(`usuário do seed ausente: ${k}`);
  }, 60_000);

  afterAll(async () => {
    if (!db) return;
    // Reposições primeiro (FK para a original), depois o resto; o histórico cai em cascata.
    const base = () =>
      db
        .from("clinic_sessions")
        .delete()
        .eq("clinic_id", CLINIC)
        .gte("session_date", MON)
        .lte("session_date", LAST)
        .gte("created_at", startedAt);
    await base().not("replacement_of_session_id", "is", null);
    await base();
    await db
      .from("clinic_recurring_schedules")
      .delete()
      .eq("clinic_id", CLINIC)
      .gte("starts_on", MON)
      .lte("starts_on", LAST)
      .gte("created_at", startedAt);
  }, 60_000);

  it("recepção agenda recorrência de 2 semanas x 2 dias (4 sessões)", async () => {
    const r = await svc.scheduleSessions(U.joice, sched({ weekdays: [1, 3], weeks: 2 }));
    expect(r).toMatchObject({ ok: true });
    if (!r.ok) return;
    expect(r.data.created).toBe(4);
    expect(r.data.recurringScheduleId).toBeTruthy();
    const { data: rows } = await db
      .from("clinic_sessions")
      .select(
        "id, session_date, recurring_schedule_id, coverage_status, created_by, status_changed_by",
      )
      .eq("clinic_id", CLINIC)
      .eq("patient_id", PATIENT.arthur)
      .gte("session_date", MON)
      .lte("session_date", LAST)
      .eq("status", "agendada");
    expect(rows.map((x: { session_date: string }) => x.session_date).sort()).toEqual([
      MON,
      WED,
      addDaysISO(MON, 7),
      addDaysISO(MON, 9),
    ]);
    for (const row of rows) {
      expect(row.recurring_schedule_id).toBeTruthy();
      expect(row.coverage_status).toBe("nao_verificada");
      expect(row.created_by).toBe(U.joice);
    }
    const { data: recs } = await db
      .from("clinic_recurring_schedules")
      .select("day_of_week")
      .in("id", [
        ...new Set(rows.map((x: { recurring_schedule_id: string }) => x.recurring_schedule_id)),
      ]);
    expect(recs.map((x: { day_of_week: number }) => x.day_of_week).sort()).toEqual([1, 3]);
    s.arthurMon = (await findSession(U.lucas, MON, "08:00")).id as string;
    s.arthurWed = (await findSession(U.lucas, WED, "08:00")).id as string;
    s.arthurMon2 = (await findSession(U.lucas, addDaysISO(MON, 7), "08:00")).id as string;
  });

  it("conflito de terapeuta por sobreposição (08:00 50 min x 08:30) devolve sugestão", async () => {
    const r = await svc.scheduleSessions(
      U.joice,
      sched({ patientId: PATIENT.pedro, roomId: ROOM(2), startTime: "08:30" }),
    );
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.error).toBe("conflito_horario");
    expect(r.conflict?.kind).toBe("terapeuta");
    expect(r.conflict?.suggestion).toEqual({ date: MON, startTime: "09:00" });
  });

  it("conflito de sala", async () => {
    const r = await svc.scheduleSessions(
      U.joice,
      sched({
        patientId: PATIENT.sofia,
        therapistUserId: U.henrique,
        specialty: "psicologia",
        roomId: ROOM(1),
        startTime: "08:15",
        durationMinutes: 30,
      }),
    );
    expect(r).toMatchObject({ ok: false, error: "conflito_horario", conflict: { kind: "sala" } });
  });

  it("conflito de criança", async () => {
    const r = await svc.scheduleSessions(
      U.joice,
      sched({
        patientId: PATIENT.arthur,
        therapistUserId: U.henrique,
        specialty: "psicologia",
        roomId: ROOM(3),
        startTime: "08:20",
        durationMinutes: 30,
      }),
    );
    expect(r).toMatchObject({
      ok: false,
      error: "conflito_horario",
      conflict: { kind: "crianca" },
    });
  });

  it("local 'clinica' sem sala falha", async () => {
    expect(scheduleInput.safeParse({ ...sched({}), roomId: null }).success).toBe(false);
    const r = await svc.scheduleSessions(U.joice, {
      ...sched({ startTime: "15:00" }),
      roomId: null,
    });
    expect(r).toMatchObject({ ok: false, error: "dados_invalidos" });
  });

  it("sem_cobertura exige motivo (schema) e com motivo grava", async () => {
    expect(
      scheduleInput.safeParse({ ...sched({}), coverage: { status: "sem_cobertura", reason: "" } })
        .success,
    ).toBe(false);
    const r = await svc.scheduleSessions(
      U.joice,
      sched({
        patientId: PATIENT.davi,
        therapistUserId: U.bianca,
        specialty: "fono",
        roomId: ROOM(2),
        startsOn: TUE,
        startTime: "10:00",
        durationMinutes: 45,
        coverage: { status: "sem_cobertura", reason: "Saldo esgotado, família ciente" },
      }),
    );
    expect(r).toMatchObject({ ok: true, data: { created: 1, recurringScheduleId: null } });
    const row = await findSession(U.bianca, TUE, "10:00");
    expect(row.coverage_status).toBe("sem_cobertura");
    expect(row.coverage_note).toBe("Saldo esgotado, família ciente");
    expect(row.coverage_decided_by).toBe(U.joice);
    s.daviTue = row.id as string;
  });

  it("particular exige o responsável financeiro do paciente e grava o aceite (R4-D2)", async () => {
    const { data: g } = await db
      .from("patient_guardians")
      .select("id")
      .eq("patient_id", PATIENT.davi)
      .eq("email", "girassol-ana@example.com")
      .single();
    const bad = await svc.scheduleSessions(
      U.joice,
      sched({
        patientId: PATIENT.sofia,
        therapistUserId: U.henrique,
        specialty: "psicologia",
        roomId: ROOM(3),
        startsOn: TUE,
        startTime: "13:00",
        coverage: {
          status: "particular",
          agreedGuardianId: g.id,
          channel: "presencial_assinado",
          reason: "Plano não cobre psicologia (QA)",
        },
      }),
    );
    expect(bad).toMatchObject({ ok: false, error: "aceite_particular_obrigatorio" });
    const good = await svc.scheduleSessions(
      U.joice,
      sched({
        patientId: PATIENT.davi,
        therapistUserId: U.henrique,
        specialty: "psicologia",
        roomId: ROOM(3),
        startsOn: TUE,
        startTime: "13:00",
        coverage: {
          status: "particular",
          agreedGuardianId: g.id,
          channel: "presencial_assinado",
          // INT-2: as datas do teste estão no passado (INT-1); o aceite precisa
          // ser anterior ao início da sessão (D2), então vai a hora informada.
          agreedAt: `${TUE}T09:00:00-03:00`,
          reason: "Plano não cobre psicologia (QA)",
        },
      }),
    );
    expect(good).toMatchObject({ ok: true, data: { created: 1 } });
    const row = await findSession(U.henrique, TUE, "13:00");
    expect(row.coverage_status).toBe("particular");
    expect(row.private_agreed_guardian_id).toBe(g.id);
    expect(row.private_agreed_at).toBeTruthy();
    const { data: agreement } = await db
      .from("session_private_agreements")
      .select("guardian_id, recorded_by, agreement_channel")
      .eq("session_id", row.id)
      .single();
    expect(agreement).toMatchObject({
      guardian_id: g.id,
      recorded_by: U.joice,
      agreement_channel: "presencial_assinado",
    });
  });

  it("Lucas (AT) marca presença na própria sessão e não consegue remarcar", async () => {
    const m = await svc.markAttendance(
      U.lucas,
      attendanceInput.parse({ clinicId: CLINIC, sessionId: s.arthurMon, status: "realizada" }),
    );
    expect(m).toMatchObject({ ok: true, data: { status: "realizada", id: s.arthurMon } });
    const row = await findSession(U.lucas, MON, "08:00");
    expect(row.status_changed_by).toBe(U.lucas);
    const r = await svc.rescheduleSession(U.lucas, {
      clinicId: CLINIC,
      sessionId: s.arthurMon2,
      scope: "esta",
      startTime: "07:00",
    });
    expect(r).toMatchObject({ ok: false, error: "sem_acesso" });
  });

  it("Lucas lista só as sessões dele ou da equipe", async () => {
    // Sessão de Sofia com Henrique: Lucas não está na equipe de Sofia.
    const other = await svc.scheduleSessions(
      U.joice,
      sched({
        patientId: PATIENT.sofia,
        therapistUserId: U.henrique,
        specialty: "psicologia",
        roomId: ROOM(1),
        startsOn: TUE,
        startTime: "14:00",
      }),
    );
    expect(other.ok).toBe(true);
    const sofiaRow = await findSession(U.henrique, TUE, "14:00");
    const r = await svc.listSessions(U.lucas, { clinicId: CLINIC, from: MON, to: LAST });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const team = new Set([PATIENT.davi, PATIENT.pedro, PATIENT.arthur]);
    for (const v of r.data)
      expect(v.therapistUserId === U.lucas || (v.patientId && team.has(v.patientId))).toBe(true);
    const ids = r.data.map((v) => v.id);
    expect(ids).toContain(s.arthurMon);
    expect(ids).toContain(s.daviTue); // Davi é da equipe do Lucas, sessão da Bianca
    expect(ids).not.toContain(sofiaRow.id);
    const daviView = r.data.find((v) => v.id === s.daviTue)!;
    expect(daviView.therapistName).toBeTruthy();
    expect(daviView.roomName).toBeTruthy();
    expect(daviView.patientName).toBeTruthy();
    // Ordem por data e hora.
    const keys = r.data.map((v) => `${v.date} ${v.startTime}`);
    expect([...keys].sort()).toEqual(keys);
    // Coordenação vê a de Sofia.
    const all = await svc.listSessions(U.renata, { clinicId: CLINIC, from: MON, to: LAST });
    expect(all.ok && all.data.map((v) => v.id)).toContain(sofiaRow.id);
  });

  it("Bianca não marca presença em sessão do Lucas", async () => {
    const r = await svc.markAttendance(
      U.bianca,
      attendanceInput.parse({ clinicId: CLINIC, sessionId: s.arthurWed, status: "realizada" }),
    );
    expect(r).toMatchObject({ ok: false, error: "sem_acesso" });
  });

  it("falta sem motivo falha", async () => {
    expect(
      attendanceInput.safeParse({
        clinicId: CLINIC,
        sessionId: s.arthurWed,
        status: "falta_justificada",
      }).success,
    ).toBe(false);
    const r = await svc.markAttendance(U.lucas, {
      clinicId: CLINIC,
      sessionId: s.arthurWed,
      status: "falta_justificada",
      absenceReason: null,
    });
    expect(r).toMatchObject({ ok: false, error: "motivo_obrigatorio" });
  });

  it("corrigir presença sem changeReason dá motivo_obrigatorio; com motivo grava falta e prazo", async () => {
    const base = {
      clinicId: CLINIC,
      sessionId: s.arthurMon,
      status: "falta_justificada",
      absenceReason: "doenca",
    };
    const r = await svc.markAttendance(U.lucas, attendanceInput.parse(base));
    expect(r).toMatchObject({ ok: false, error: "motivo_obrigatorio" });
    const r2 = await svc.markAttendance(
      U.lucas,
      attendanceInput.parse({ ...base, changeReason: "marcado errado" }),
    );
    expect(r2).toMatchObject({
      ok: true,
      data: {
        status: "falta_justificada",
        absenceReason: "doenca",
        replacementDeadline: addDaysISO(MON, 30),
      },
    });
    const { data: row } = await db
      .from("clinic_sessions")
      .select("attendance_policy_id")
      .eq("id", s.arthurMon)
      .single();
    expect(row.attendance_policy_id).toBeTruthy();
  });

  it("histórico registra realizada -> falta com motivo", async () => {
    const r = await svc.getSessionHistory(U.renata, { clinicId: CLINIC, sessionId: s.arthurMon });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.data.map((h) => [h.fromStatus, h.toStatus])).toEqual([
      [null, "agendada"],
      ["agendada", "realizada"],
      ["realizada", "falta_justificada"],
    ]);
    const last = r.data[2];
    expect(last.reason).toBe("marcado errado");
    expect(last.absenceReason).toBe("doenca");
    expect(last.changedByName).toBeTruthy();
  });

  it("reposição criada a partir da falta (e só uma)", async () => {
    const input = {
      clinicId: CLINIC,
      originalSessionId: s.arthurMon,
      date: WED,
      startTime: "11:00",
      therapistUserId: U.lucas,
      roomId: ROOM(3),
      location: "clinica" as const,
    };
    const r = await svc.createReplacement(U.renata, input);
    expect(r).toMatchObject({
      ok: true,
      data: {
        sessionType: "reposicao",
        replacementOfSessionId: s.arthurMon,
        patientId: PATIENT.arthur,
        specialty: "aba",
        status: "agendada",
      },
    });
    const again = await svc.createReplacement(U.renata, { ...input, startTime: "16:00" });
    expect(again).toMatchObject({ ok: false, error: "dados_invalidos" });
    // Sessão agendada não gera reposição.
    const notAllowed = await svc.createReplacement(U.renata, {
      ...input,
      originalSessionId: s.arthurWed,
      startTime: "17:00",
    });
    expect(notAllowed).toMatchObject({ ok: false, error: "dados_invalidos" });
  });

  it("recepção remarca 'esta' com checagem de conflito e cancela 'todas_as_proximas'", async () => {
    const r = await svc.rescheduleSession(U.joice, {
      clinicId: CLINIC,
      sessionId: s.arthurMon2,
      scope: "esta",
      startTime: "07:00",
    });
    expect(r).toMatchObject({ ok: true, data: { updated: 1 } });
    // Mover a de quarta para cima da reposição das 11:00 (mesma criança e profissional) conflita.
    const c = await svc.rescheduleSession(U.joice, {
      clinicId: CLINIC,
      sessionId: s.arthurWed,
      scope: "esta",
      startTime: "11:30",
    });
    expect(c).toMatchObject({
      ok: false,
      error: "conflito_horario",
      conflict: { kind: "terapeuta" },
    });
    const x = await svc.cancelSession(U.joice, {
      clinicId: CLINIC,
      sessionId: s.arthurWed,
      scope: "todas_as_proximas",
      by: "clinica",
      reason: "feriado",
    });
    expect(x).toMatchObject({ ok: true, data: { cancelled: 2 } });
  });

  it("coordenação de outra clínica recebe sem_acesso", async () => {
    expect(
      await svc.listSessions(U.outra, { clinicId: CLINIC, from: MON, to: LAST }),
    ).toMatchObject({ ok: false, error: "sem_acesso" });
    expect(
      await svc.scheduleSessions(U.outra, sched({ startsOn: TUE, startTime: "18:00" })),
    ).toMatchObject({ ok: false, error: "sem_acesso" });
    expect(
      await svc.getSessionHistory(U.outra, { clinicId: CLINIC, sessionId: s.arthurMon }),
    ).toMatchObject({ ok: false, error: "sem_acesso" });
  });

  it("faturamento lista mas não agenda", async () => {
    const l = await svc.listSessions(U.claudia, { clinicId: CLINIC, from: MON, to: LAST });
    expect(l.ok).toBe(true);
    expect(l.ok && l.data.length).toBeGreaterThan(0);
    const r = await svc.scheduleSessions(U.claudia, sched({ startsOn: TUE, startTime: "18:00" }));
    expect(r).toMatchObject({ ok: false, error: "sem_acesso" });
  });

  it("supervisor (Marcos) não agenda nem remarca", async () => {
    const r = await svc.scheduleSessions(U.marcos, sched({ startsOn: TUE, startTime: "18:00" }));
    expect(r).toMatchObject({ ok: false, error: "sem_acesso" });
  });

  // ── Doc 65 (sintéticos, rodada 2) ────────────────────────────────────────
  it("P-02: presença em sessão futura é recusada (falta avisada antecipada é aceita)", async () => {
    const fut = "2027-11-24";
    const r = await svc.scheduleSessions(
      U.joice,
      sched({
        startsOn: fut,
        startTime: "07:15",
        roomId: ROOM(3),
        therapistUserId: U.henrique,
        patientId: PATIENT.pedro,
        specialty: "to",
      }),
    );
    expect(r.ok).toBe(true);
    const { data: row } = await db
      .from("clinic_sessions")
      .select("id")
      .eq("clinic_id", CLINIC)
      .eq("session_date", fut)
      .eq("start_time", "07:15:00")
      .eq("therapist_user_id", U.henrique)
      .single();
    try {
      const m = await svc.markAttendance(
        U.joice,
        attendanceInput.parse({ clinicId: CLINIC, sessionId: row.id, status: "realizada" }),
      );
      expect(m).toMatchObject({ ok: false, error: "dados_invalidos" });
      const semAviso = await svc.markAttendance(
        U.joice,
        attendanceInput.parse({
          clinicId: CLINIC,
          sessionId: row.id,
          status: "falta_nao_justificada",
          absenceReason: "sem_aviso",
        }),
      );
      expect(semAviso).toMatchObject({ ok: false, error: "dados_invalidos" });
      const avisada = await svc.markAttendance(
        U.joice,
        attendanceInput.parse({
          clinicId: CLINIC,
          sessionId: row.id,
          status: "falta_justificada",
          absenceReason: "doenca",
          notifiedBy: "familia",
        }),
      );
      expect(avisada).toMatchObject({ ok: true, data: { status: "falta_justificada" } });
    } finally {
      await db.from("clinic_sessions").delete().eq("id", row.id);
    }
  }, 60_000);

  it("P-01: falta sem tipo e motivo dá mensagem clara (sem erro do banco)", async () => {
    const m = await svc.markAttendance(U.joice, {
      clinicId: CLINIC,
      sessionId: s.arthurMon2,
      status: "falta_justificada",
    } as never);
    expect(m.ok).toBe(false);
    if (!m.ok) {
      expect(m.error).toBe("motivo_obrigatorio");
      expect(m.message).not.toMatch(/constraint|violates|relation|clinic_sessions/i);
    }
  });

  it("saldo volta quando a sessão vira falta ou a presença é desfeita", async () => {
    const { data: auth, error: aErr } = await db
      .from("insurance_authorizations")
      .insert({
        clinic_id: CLINIC,
        patient_profile_id: PATIENT.arthur,
        insurance_plan: "Cooperativa Gama QA",
        authorization_number: `QA-INT-${Date.now()}`,
        specialty: "aba",
        valid_from: addDaysISO(MON, -30),
        valid_until: addDaysISO(MON, 60),
        sessions_authorized: 10,
        status: "ativa",
        created_by: U.renata,
      })
      .select("id")
      .single();
    expect(aErr).toBeNull();
    const r = await svc.scheduleSessions(
      U.joice,
      sched({ startsOn: WED, startTime: "17:00", roomId: ROOM(2) }),
    );
    expect(r.ok).toBe(true);
    const sess = await findSession(U.lucas, WED, "17:00");
    const done = async () => {
      const { data } = await db
        .from("insurance_authorization_balance")
        .select("sessions_done")
        .eq("authorization_id", auth.id)
        .single();
      return Number(data.sessions_done);
    };
    try {
      const link = await db
        .from("clinic_sessions")
        .update({ insurance_authorization_id: auth.id })
        .eq("id", sess.id);
      expect(link.error).toBeNull();
      expect(
        (
          await svc.markAttendance(
            U.joice,
            attendanceInput.parse({ clinicId: CLINIC, sessionId: sess.id, status: "realizada" }),
          )
        ).ok,
      ).toBe(true);
      expect(await done()).toBe(1);
      // Outra pessoa corrigindo exige motivo (quem marcou desfaz no 1º minuto sem motivo).
      expect(
        await svc.markAttendance(
          U.renata,
          attendanceInput.parse({ clinicId: CLINIC, sessionId: sess.id, status: "agendada" }),
        ),
      ).toMatchObject({ ok: false, error: "motivo_obrigatorio" });
      expect(
        (
          await svc.markAttendance(
            U.joice,
            attendanceInput.parse({
              clinicId: CLINIC,
              sessionId: sess.id,
              status: "agendada",
            }),
          )
        ).ok,
      ).toBe(true);
      expect(await done()).toBe(0);
      // Realizada -> falta também devolve.
      expect(
        (
          await svc.markAttendance(
            U.joice,
            attendanceInput.parse({ clinicId: CLINIC, sessionId: sess.id, status: "realizada" }),
          )
        ).ok,
      ).toBe(true);
      expect(await done()).toBe(1);
      expect(
        (
          await svc.markAttendance(
            U.joice,
            attendanceInput.parse({
              clinicId: CLINIC,
              sessionId: sess.id,
              status: "falta_justificada",
              absenceReason: "doenca",
              changeReason: "Marcado errado",
            }),
          )
        ).ok,
      ).toBe(true);
      expect(await done()).toBe(0);
      const { data: leg } = await db
        .from("insurance_authorizations")
        .select("sessions_used")
        .eq("id", auth.id)
        .single();
      expect(leg.sessions_used).toBe(0);
    } finally {
      await db.from("clinic_sessions").delete().eq("id", sess.id);
      await db.from("insurance_authorizations").delete().eq("id", auth.id);
    }
  }, 60_000);
});
