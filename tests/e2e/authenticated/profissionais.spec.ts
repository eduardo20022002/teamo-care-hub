import { qa } from "../support/env";
import { annotateIssue } from "../support/known-issues";
import { ProfissionaisPage } from "../support/pages/flows";
import { expect, test } from "../fixtures/auth";

test.describe("profissionais", () => {
  test("cadastra profissional SEM e-mail (e-mail é opcional)", async ({ app: page }, testInfo) => {
    annotateIssue(testInfo, "P8", "ProfessionalFormDialog.tsx; src/lib/validation.ts:13");
    const profissionais = new ProfissionaisPage(page);
    await profissionais.open();
    const name = qa("Profissional");
    await profissionais.fillWithoutEmail(name);
    await profissionais.submitButton().click();

    await expect(
      page.getByText("Informe seu e-mail."),
      "mensagem de e-mail obrigatório (e fala 'seu' e-mail)",
    ).toHaveCount(0);
    await expect(page.getByText("Profissional cadastrado com sucesso.")).toBeVisible();
    await expect(page.getByText(name).first()).toBeVisible();
  });

  test("nome e especialidade continuam obrigatórios, com mensagem clara", async ({ app: page }) => {
    const profissionais = new ProfissionaisPage(page);
    await profissionais.open();
    await profissionais.addButton().click();
    await profissionais.submitButton().click();
    await expect(page.getByText("Informe o nome.")).toBeVisible();
    await expect(page.getByText("Informe a especialidade.")).toBeVisible();
  });
});
