import { qa } from "../support/env";
import { DocumentosPage } from "../support/pages/flows";
import { expect, test } from "../fixtures/auth";

/** Plano gratuito aceita só 1 documento: use conta premium de teste (E2E_ACCOUNT_IS_PREMIUM=true). */
test.describe("documentos", () => {
  test("envia um PNG fictício 'QA' e ele aparece na lista com data no formato dd/mm/aaaa", async ({
    app: page,
  }) => {
    const documentos = new DocumentosPage(page);
    await documentos.open();
    const title = qa("Documento");
    await documentos.uploadPng(title);
    const card = page.getByText(title).first();
    await expect(card).toBeVisible();
    await expect(page.locator("body")).toContainText(/\d{2}\/\d{2}\/\d{4}/);
  });

  test("enviar sem arquivo diz o que fazer", async ({ app: page }) => {
    const documentos = new DocumentosPage(page);
    await documentos.open();
    await documentos.addButton().click();
    // botão desabilitado até haver arquivo
    await expect(
      documentos.sheet().getByRole("button", { name: /^Enviar (arquivo|\d+ arquivos)$/ }),
    ).toBeDisabled();
  });
});
