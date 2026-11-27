// Integração do adaptador das telas da família (parte C) contra o TEAmo - Dev.
// Só roda com DEV_INTEGRATION=1 e a URL do Dev. Só lê o seed Girassol QA.
import { beforeAll, describe, expect, it } from "vitest";

const ENABLED =
  process.env.DEV_INTEGRATION === "1" &&
  (process.env.SUPABASE_URL ?? "").includes("lrbpuznfwqzhqudptnyj");

describe.skipIf(!ENABLED)("gateway da família (parte C) · TEAmo - Dev", () => {
  let svc: typeof import("@/server/clinic/familia-gateway.service");
  const ids: Record<string, string> = {};
  beforeAll(async () => {
    svc = await import("@/server/clinic/familia-gateway.service");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 });
    for (const u of data.users) {
      if (u.email === "girassol-ana@example.com") ids.ana = u.id;
      if (u.email === "girassol-carlos@example.com") ids.carlos = u.id;
      if (u.email === "girassol-lourdes@example.com") ids.lourdes = u.id;
    }
  }, 30_000);

  it("Ana vê o vínculo com a Girassol e as sessões do Davi, sem campos internos", async () => {
    const links = await svc.listLinksForFamily(ids.ana);
    expect(links.some((l) => l.clinicName === "Clínica Girassol QA" && l.status === "ativo")).toBe(true);
    const now = Date.now();
    const sessions = await svc.listSessionsForFamily(ids.ana, {
      from: new Date(now - 14 * 864e5).toISOString(),
      to: new Date(now + 60 * 864e5).toISOString(),
    });
    expect(sessions.length).toBeGreaterThan(0);
    for (const s of sessions) {
      expect(s.childName).toBe("Davi QA");
      expect(s.linkId).not.toBe("");
      expect(new Date(s.endsAt).getTime()).toBeGreaterThan(new Date(s.startsAt).getTime());
      expect(Object.keys(s)).not.toContain("notes");
      expect(Object.keys(s)).not.toContain("coverageStatus");
    }
  }, 30_000);

  it("Carlos (sem vínculo ativo) não vê sessões da clínica", async () => {
    const now = Date.now();
    const sessions = await svc.listSessionsForFamily(ids.carlos, {
      from: new Date(now - 14 * 864e5).toISOString(),
      to: new Date(now + 60 * 864e5).toISOString(),
    });
    expect(sessions).toEqual([]);
  }, 30_000);

  it("convite inexistente devolve nao_encontrado, sem dados", async () => {
    const r = await svc.getInviteForFamily("x".repeat(43), null, null);
    expect(r.state).toBe("nao_encontrado");
    expect(r.clinicName).toBe("");
  });

  it("localToIso converte horário de São Paulo para UTC", () => {
    expect(svc.localToIso("2026-11-27", "08:00")).toBe("2026-11-27T11:00:00.000Z");
    expect(svc.localToIso("2026-11-27", "23:30", 50)).toBe("2026-11-28T03:20:00.000Z");
  });
});
