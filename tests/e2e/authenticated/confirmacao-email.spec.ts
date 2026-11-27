import { E2E } from "../support/env";
import { annotateIssue } from "../support/known-issues";
import { LoginPage, VerificarContaPage } from "../support/pages/auth";
import { expect, test } from "../fixtures/auth";

/**
 * Problema 1 (crítico): quem não confirmou o e-mail precisa chegar à tela do código de 6 dígitos
 * e entender o que fazer. Exige uma conta de teste com e-mail NÃO confirmado
 * (E2E_UNCONFIRMED_EMAIL / E2E_UNCONFIRMED_PASSWORD). O cadastro completo com leitura de caixa
 * de e-mail ainda é manual (ver README, próximos passos).
 */
test.describe("confirmação de e-mail", () => {
  test.skip(
    !E2E.unconfirmedEmail || !E2E.unconfirmedPassword,
    "defina E2E_UNCONFIRMED_EMAIL e E2E_UNCONFIRMED_PASSWORD",
  );

  test("login com e-mail não confirmado explica e leva à tela do código", async ({
    page,
  }, testInfo) => {
    annotateIssue(testInfo, "P1");
    const login = new LoginPage(page);
    await login.open();
    await login.fill(E2E.unconfirmedEmail, E2E.unconfirmedPassword);
    await login.submit();

    await expect(page.getByText("Seu e-mail ainda não foi confirmado.")).toBeVisible();
    await page.getByRole("link", { name: /Verificar agora/ }).click();

    const verificar = new VerificarContaPage(page);
    await expect(page).toHaveURL(/\/verificar-conta/);
    await expect(verificar.heading()).toBeVisible();
    await expect(verificar.codeInput()).toBeVisible();
    await expect(verificar.confirmButton()).toBeDisabled();
    await expect(verificar.resendButton()).toBeVisible();
  });

  test("código inválido mostra mensagem que diz o que fazer", async ({ page }, testInfo) => {
    annotateIssue(testInfo, "P1");
    const login = new LoginPage(page);
    await login.open();
    await login.fill(E2E.unconfirmedEmail, E2E.unconfirmedPassword);
    await login.submit();
    await page.getByRole("link", { name: /Verificar agora/ }).click();

    const verificar = new VerificarContaPage(page);
    await verificar.codeInput().fill("000000");
    await expect(page.getByText(/Código inválido/)).toBeVisible();
  });
});
