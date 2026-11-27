// M7 · Edge Functions acionáveis com a chave pública (#116 #117) e comparação
// de segredo fora de tempo constante (#94). Segredos abaixo são fictícios.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, it, expect, vi } from "vitest";
import { isInternalCall, timingSafeEqualStr } from "../_shared/internal-auth.ts";
import { createGenerateSessionsHandler } from "../generate-clinic-sessions/handler.ts";
import { createAgendaSchedulerHandler } from "../agenda-scheduler/handler.ts";

const SERVICE = "qa-service-role-key-ficticia";
const ANON = "qa-anon-key-publica-ficticia";
const env = (name: string) =>
  ({ SUPABASE_URL: "http://qa.local", SUPABASE_SERVICE_ROLE_KEY: SERVICE })[name];
const SCHEDULE = "00000000-0000-4000-a000-000000000001";

function req(auth: string | null, body: unknown = { schedule_id: SCHEDULE, weeks_ahead: 2 }) {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (auth) headers.Authorization = `Bearer ${auth}`;
  return new Request("http://qa.local/fn", { method: "POST", headers, body: JSON.stringify(body) });
}

function fakeClient() {
  const upsert = vi.fn(async () => ({ error: null, count: 2 }));
  const rpc = vi.fn(async () => ({ error: null }));
  const client = {
    rpc,
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: {
              id: SCHEDULE, clinic_id: "clinic-a", active: true, starts_on: "2026-01-01", ends_on: null,
              day_of_week: 1, therapist_user_id: "t", room_id: "r", patient_name: "QA",
              start_time: "09:00", duration_minutes: 60, session_type: "terapeutica",
            },
            error: null,
          }),
        }),
      }),
      upsert,
    }),
  };
  return { client, upsert, rpc, createClient: vi.fn(() => client) };
}

describe("_shared/internal-auth", () => {
  it("compara segredos corretamente", async () => {
    expect(await timingSafeEqualStr("abc", "abc")).toBe(true);
    expect(await timingSafeEqualStr("abc", "abd")).toBe(false);
    expect(await timingSafeEqualStr("abc", "abcd")).toBe(false);
  });

  it("aceita só service role ou token interno; recusa anon e ausência", async () => {
    const s = { serviceRoleKey: SERVICE, internalToken: "qa-interno" };
    expect(await isInternalCall(req(SERVICE), s)).toBe(true);
    expect(await isInternalCall(req(ANON), s)).toBe(false);
    expect(await isInternalCall(req(null), s)).toBe(false);
    const viaHeader = new Request("http://qa.local", { headers: { "x-internal-token": "qa-interno" } });
    expect(await isInternalCall(viaHeader, s)).toBe(true);
    expect(await isInternalCall(viaHeader, { serviceRoleKey: SERVICE })).toBe(false);
  });
});

describe("#116 generate-clinic-sessions", () => {
  it("recusa a chave pública (anon) com 401 e não toca no banco", async () => {
    const f = fakeClient();
    const res = await createGenerateSessionsHandler({ createClient: f.createClient, env })(req(ANON));
    expect(res.status).toBe(401);
    expect(f.createClient).not.toHaveBeenCalled();
  });

  it("recusa chamada sem Authorization", async () => {
    const f = fakeClient();
    const res = await createGenerateSessionsHandler({ createClient: f.createClient, env })(req(null));
    expect(res.status).toBe(401);
  });

  it("aceita a chamada interna do backend", async () => {
    const f = fakeClient();
    const res = await createGenerateSessionsHandler({ createClient: f.createClient, env })(req(SERVICE));
    expect(res.status).toBe(200);
    expect(f.upsert).toHaveBeenCalled();
  });

  it("limita weeks_ahead a 52 semanas", async () => {
    const f = fakeClient();
    await createGenerateSessionsHandler({ createClient: f.createClient, env })(
      req(SERVICE, { schedule_id: SCHEDULE, weeks_ahead: 100000 }),
    );
    const rows = (f.upsert.mock.calls[0] as unknown as [unknown[]])[0];
    expect(rows.length).toBeLessThanOrEqual(53);
  });
});

describe("#117 agenda-scheduler", () => {
  it("recusa a chave pública (anon) com 401", async () => {
    const f = fakeClient();
    const res = await createAgendaSchedulerHandler({ createClient: f.createClient, env })(req(ANON));
    expect(res.status).toBe(401);
    expect(f.rpc).not.toHaveBeenCalled();
  });

  it("aceita a chamada interna", async () => {
    const f = fakeClient();
    const res = await createAgendaSchedulerHandler({ createClient: f.createClient, env })(req(SERVICE));
    expect(res.status).toBe(200);
    expect(f.rpc).toHaveBeenCalledWith("schedule_agenda_notifications");
  });
});

describe("ligação nos index.ts", () => {
  const read = (p: string) => readFileSync(fileURLToPath(new URL(`../${p}`, import.meta.url)), "utf8");
  it("index.ts das funções usam os handlers protegidos", () => {
    expect(read("generate-clinic-sessions/index.ts")).toContain("createGenerateSessionsHandler");
    expect(read("agenda-scheduler/index.ts")).toContain("createAgendaSchedulerHandler");
  });
  it("#94 campaign-dispatch não compara o token com !==", () => {
    const code = read("campaign-dispatch/index.ts");
    expect(code).not.toMatch(/!==\s*CRON_TOKEN/);
    expect(code).toContain("timingSafeEqualStr(");
  });
});
