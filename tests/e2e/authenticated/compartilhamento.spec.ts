import { E2E } from "../support/env";
import { CompartilhamentosPage } from "../support/pages/flows";
import { expect, test } from "../fixtures/auth";

/**
 * Compartilhamento externo (link com validade). Exige conta PREMIUM de teste e ao menos
 * 1 documento e 1 profissional cadastrados (rode antes documentos e profissionais).
 * O profissional QA fica sem e-mail: nenhum convite é enviado.
 */
test.describe("compartilhamento externo", () => {
  test.skip(
    !E2E.premium,
    "defina E2E_ACCOUNT_IS_PREMIUM=true (compartilhamento exige plano premium)",
  );

  test("gera link de 24 h em poucos cliques e depois revoga", async ({ app: page }) => {
    const compartilhamentos = new CompartilhamentosPage(page);
    await compartilhamentos.open();
    let clicks = 0;
    const click = async (locator: import("@playwright/test").Locator) => {
      await locator.click();
      clicks++;
    };

    await click(compartilhamentos.newButton());
    const sheet = compartilhamentos.sheet();
    await expect(
      sheet.getByRole("heading", { name: "Compartilhar com profissional" }),
    ).toBeVisible();

    await click(sheet.getByRole("checkbox").first()); // primeiro documento
    await click(sheet.getByRole("button", { name: "Avançar" }));
    await click(sheet.getByRole("button", { name: /QA Profissional/ }).first());
    await click(sheet.getByRole("button", { name: "Avançar" }));
    await click(sheet.getByRole("button", { name: "24 horas" }));
    await click(sheet.getByRole("button", { name: "Gerar link" }));

    await expect(page.getByText("Compartilhamento criado.")).toBeVisible();
    await expect(sheet.getByText("Link gerado com segurança")).toBeVisible();
    await expect(sheet.locator("input[readonly]")).toHaveValue(/\/compartilhamento\/.+/);
    await expect(sheet.getByText(/Expira em/)).toBeVisible();
    expect(clicks, "cliques até gerar o link (relatório: 8)").toBeLessThanOrEqual(8);

    await sheet.getByRole("button", { name: "Concluir" }).click();

    // limpeza: revoga o link criado
    await page.getByRole("button", { name: "Revogar acesso" }).first().click();
    await page.getByRole("button", { name: "Revogar", exact: true }).click();
    await expect(page.getByText("Compartilhamento revogado.")).toBeVisible();
  });

  test("a página de compartilhamentos tem caminho de volta", async ({ app: page }, testInfo) => {
    testInfo.annotations.push({
      type: "known-issue",
      description: "P10 - /compartilhamentos sem 'voltar'",
    });
    await new CompartilhamentosPage(page).open();
    await expect(
      page
        .getByRole("button", { name: /Voltar/ })
        .or(page.getByRole("link", { name: /Voltar/ }))
        .first(),
    ).toBeVisible();
  });
});
