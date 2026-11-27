// M7 · #34: regressão estática do aceite e da aprovação do convite.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";

const code = readFileSync(fileURLToPath(new URL("../care-sharing.functions.ts", import.meta.url)), "utf8");
const body = (name: string) => {
  const i = code.indexOf(`export const ${name} `);
  return code.slice(i, code.indexOf("export const ", i + 1));
};

describe("#34 care-sharing", () => {
  it("acceptCareInviteServer confere o e-mail antes de marcar o convite como aceito", () => {
    const b = body("acceptCareInviteServer");
    const check = b.indexOf("emailsMatch(accountEmail, ctx.invite.invitee_email)");
    expect(check).toBeGreaterThan(-1);
    expect(check).toBeLessThan(b.indexOf('status: "accepted"'));
  });
  it("approveAccessServer não cria acesso para conta de outro e-mail", () => {
    const b = body("approveAccessServer");
    const check = b.indexOf("emailsMatch(acceptedAuth?.user?.email, inv.invitee_email)");
    expect(check).toBeGreaterThan(-1);
    expect(check).toBeLessThan(b.indexOf("createCareAccess("));
  });
});
