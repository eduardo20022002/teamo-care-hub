// M7 · #34: convite de cuidado compartilhado só vale para a conta do e-mail convidado.
import { describe, it, expect, vi } from "vitest";

vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    auth: { admin: { getUserById: async (id: string) => ({ data: { user: { email: id === "u-convidada" ? "Convidada.QA@example.test" : "outra.QA@example.test" } } }) } },
  },
}));

const { emailsMatch, resolveAccountEmail } = await import("@/lib/invite-email.server");

describe("#34 vinculação do convite ao e-mail", () => {
  it("compara sem diferenciar maiúsculas e espaços", () => {
    expect(emailsMatch(" Convidada.QA@example.test ", "convidada.qa@example.test")).toBe(true);
  });
  it("recusa outro e-mail ou e-mail ausente", () => {
    expect(emailsMatch("outra.qa@example.test", "convidada.qa@example.test")).toBe(false);
    expect(emailsMatch(null, "convidada.qa@example.test")).toBe(false);
    expect(emailsMatch("", "")).toBe(false);
  });
  it("usa o e-mail do JWT e, sem ele, o do Auth Admin", async () => {
    expect(await resolveAccountEmail("qualquer", { email: "jwt.qa@example.test" })).toBe("jwt.qa@example.test");
    expect(await resolveAccountEmail("u-convidada", {})).toBe("Convidada.QA@example.test");
  });
});
