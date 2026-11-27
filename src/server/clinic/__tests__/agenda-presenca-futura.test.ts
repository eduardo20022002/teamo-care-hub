// Presença futura bloqueada no servidor (REVISAO-DESIGN item 2; doc 52 T9).
// Unitário, sem banco: access.server é trocado por um dublê; se markAttendance
// tentar gravar, o dublê do db quebra o teste.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const { dbFrom, sessaoAtual } = vi.hoisted(() => ({
  dbFrom: vi.fn(() => {
    throw new Error("não deveria tocar no banco");
  }),
  sessaoAtual: { value: { id: "s1", session_date: "2026-11-28", start_time: "08:00", status: "agendada" } },
}));

vi.mock("@/server/clinic/access.server", async (importOriginal) => {
  const real = await importOriginal<typeof import("@/server/clinic/access.server")>();
  return {
    ...real,
    db: { from: dbFrom },
    assertSessionAccess: vi.fn(async () => ({ role: "coordinator", session: sessaoAtual.value })),
    logClinicEvent: vi.fn(),
  };
});

import {
  FUTURE_ATTENDANCE_MESSAGE,
  markAttendance,
} from "@/server/clinic/agenda.service";

const CLINIC = "a0000000-0000-4000-b000-000000000001";
const SESSION = "c0000000-0000-4000-b000-000000000001";

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  // 27/11/2026 22:30 em São Paulo = 28/11 01:30 UTC: "hoje" ainda é 27/11.
  vi.setSystemTime(new Date("2026-11-28T01:30:00Z"));
});
afterAll(() => vi.useRealTimers());

describe("markAttendance com sessão de amanhã (fuso de São Paulo)", () => {
  it("recusa 'realizada' sem gravar nada", async () => {
    const r = await markAttendance("u1", {
      clinicId: CLINIC,
      sessionId: SESSION,
      status: "realizada",
    });
    expect(r).toEqual({ ok: false, error: "dados_invalidos", message: FUTURE_ATTENDANCE_MESSAGE });
    expect(dbFrom).not.toHaveBeenCalled();
  });
  it("falta avisada com antecedência passa da checagem (regra da INT-1, doc 65)", async () => {
    const r = await markAttendance("u1", {
      clinicId: CLINIC,
      sessionId: SESSION,
      status: "falta_justificada",
      absenceReason: "doenca",
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe("erro_interno");
    expect(dbFrom).toHaveBeenCalled();
    dbFrom.mockClear();
  });
  it("recusa falta sem aviso antes do horário", async () => {
    const r = await markAttendance("u1", {
      clinicId: CLINIC,
      sessionId: SESSION,
      status: "falta_nao_justificada",
      absenceReason: "sem_aviso",
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.message).toBe(FUTURE_ATTENDANCE_MESSAGE);
    expect(dbFrom).not.toHaveBeenCalled();
  });
  it("sessão de hoje passa da checagem de data (e chega ao banco)", async () => {
    sessaoAtual.value = { id: "s1", session_date: "2026-11-27", start_time: "08:00", status: "agendada" };
    const r = await markAttendance("u1", {
      clinicId: CLINIC,
      sessionId: SESSION,
      status: "realizada",
    });
    // O dublê do banco quebra: vira erro_interno, sem detalhe.
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toBe("erro_interno");
    expect(dbFrom).toHaveBeenCalled();
  });
});
