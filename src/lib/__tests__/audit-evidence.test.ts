// M7 · #74 audit log forjável e #104 IP informado pelo cliente.
import { describe, it, expect } from "vitest";
import { resolveAuditUserId, hashIpForEvidence } from "@/lib/audit-evidence.server";

const VITIMA = "00000000-0000-4000-a000-0000000000aa";
const ATACANTE = "00000000-0000-4000-a000-0000000000bb";
const verify = async (t: string) => (t === "token-valido-do-atacante" ? ATACANTE : null);

describe("#74 resolveAuditUserId", () => {
  it("usa o usuário do token verificado", async () => {
    expect(await resolveAuditUserId("Bearer token-valido-do-atacante", verify)).toBe(ATACANTE);
  });
  it("sem token ou com token inválido o evento fica sem usuário (nunca o userId do corpo)", async () => {
    expect(await resolveAuditUserId(null, verify)).toBeNull();
    expect(await resolveAuditUserId("Bearer forjado", verify)).toBeNull();
    expect(await resolveAuditUserId(`Bearer ${VITIMA}`, verify)).toBeNull();
  });
  it("erro na verificação não vira usuário", async () => {
    expect(await resolveAuditUserId("Bearer x", async () => { throw new Error("rede"); })).toBeNull();
  });
});

describe("#104 hashIpForEvidence", () => {
  it("é determinístico, curto e não guarda o IP em claro", async () => {
    const h = await hashIpForEvidence("203.0.113.7", undefined);
    expect(h).toMatch(/^[0-9a-f]{16}$/);
    expect(await hashIpForEvidence("203.0.113.7", undefined)).toBe(h);
    expect(h).not.toContain("203");
  });
  it("com pepper o hash muda (HMAC) e IP desconhecido vira null", async () => {
    expect(await hashIpForEvidence("203.0.113.7", "pepper-qa")).not.toBe(await hashIpForEvidence("203.0.113.7", undefined));
    expect(await hashIpForEvidence("unknown", undefined)).toBeNull();
  });
});
