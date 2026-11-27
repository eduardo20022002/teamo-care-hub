// M7 · regressão estática: a ServerFn pública de auditoria não grava o userId do
// corpo e tem rate limit; a confirmação de comunicação não aceita IP do cliente.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";

const read = (p: string) => readFileSync(fileURLToPath(new URL(`../../${p}`, import.meta.url)), "utf8");

describe("#74 logAuthEventServer", () => {
  const code = read("lib/audit.functions.ts");
  it("não grava user_id vindo do corpo", () => {
    expect(code).not.toContain("user_id: data.userId");
    expect(code).toContain("resolveAuditUserId(");
  });
  it("tem rate limit por IP", () => {
    expect(code).toMatch(/rateLimit\(`audit:\$\{ip\}`/);
  });
  it("o cliente envia o token da sessão", () => {
    expect(read("services/audit.service.ts")).toContain("headers: await authHeaders()");
  });
});

describe("#104 confirmCommunicationServer", () => {
  const code = read("lib/clinic-communication.functions.ts");
  it("não aceita ipAddress no corpo e usa o IP da requisição", () => {
    expect(code).not.toContain("ipAddress");
    expect(code).toContain("hashIpForEvidence(ip)");
  });
});
