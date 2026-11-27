import { annotateIssue } from "../support/known-issues";
import { expectTouchTarget } from "../support/touch";
import { test } from "../fixtures/public";

/**
 * Alvos de toque >= 44x44 px nas telas públicas (problema 6 do relatório).
 * Os que ainda estão abaixo do mínimo usam test.fail() e viram regressão quando corrigidos.
 */
test.describe("alvos de toque: já conformes", () => {
  test("login: campos e botão principal >= 44 px", async ({ page }) => {
    await page.goto("/login");
    await expectTouchTarget(page.locator("#login-email"), "campo e-mail");
    await expectTouchTarget(page.locator("#login-password"), "campo senha");
    await expectTouchTarget(
      page.getByRole("button", { name: "Entrar", exact: true }),
      "botão Entrar",
    );
  });

  test("cadastro: campos, tipos de conta e botão principal >= 44 px", async ({ page }) => {
    await page.goto("/cadastro");
    await expectTouchTarget(page.locator("#signup-name"), "campo nome");
    await expectTouchTarget(page.locator("#signup-email"), "campo e-mail");
    await expectTouchTarget(
      page.getByRole("button", { name: /Responsável \/ Familiar/ }),
      "tipo de conta Responsável",
    );
    await expectTouchTarget(
      page.getByRole("button", { name: "Criar minha conta" }),
      "botão Criar minha conta",
    );
    await expectTouchTarget(
      page.locator("label:has(input[type=checkbox])"),
      "linha do aceite dos termos",
      38,
    );
  });
});

test.describe("alvos de toque: problema 6 ainda aberto", () => {
  test("login: olho da senha >= 44x44", async ({ page }, testInfo) => {
    test.fail(true, "P6: olho da senha tem 16x16");
    annotateIssue(testInfo, "P6", "src/routes/login.tsx (botão Mostrar senha)");
    await page.goto("/login");
    await expectTouchTarget(
      page.getByRole("button", { name: "Mostrar senha" }),
      "olho da senha (login)",
    );
  });

  test("cadastro: olhos de senha >= 44x44", async ({ page }, testInfo) => {
    test.fail(true, "P6: olhos de senha têm 16x16");
    annotateIssue(testInfo, "P6", "src/routes/cadastro.tsx (2 botões Mostrar senha)");
    await page.goto("/cadastro");
    await expectTouchTarget(
      page.getByRole("button", { name: "Mostrar senha" }).nth(0),
      "olho da senha",
    );
    await expectTouchTarget(
      page.getByRole("button", { name: "Mostrar senha" }).nth(1),
      "olho da confirmação",
    );
  });

  test("login: links 'Esqueci minha senha' e 'Cadastre-se' >= 44 px de altura", async ({
    page,
  }, testInfo) => {
    test.fail(true, "P6: links com 17-20 px de altura");
    annotateIssue(testInfo, "P6", "src/routes/login.tsx");
    await page.goto("/login");
    await expectTouchTarget(
      page.getByRole("link", { name: "Esqueci minha senha" }),
      "link Esqueci minha senha",
    );
    await expectTouchTarget(page.getByRole("link", { name: "Cadastre-se" }), "link Cadastre-se");
  });

  test("cadastro: caixa visual do aceite dos termos >= 44x44", async ({ page }, testInfo) => {
    test.fail(true, "P6: caixa de seleção visual tem 18x18");
    annotateIssue(testInfo, "P6", "src/routes/cadastro.tsx (checkbox dos termos)");
    await page.goto("/cadastro");
    await expectTouchTarget(
      page.locator("label:has(input[type=checkbox]) > span").first(),
      "caixa de aceite dos termos",
    );
  });
});
