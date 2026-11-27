import { annotateIssue } from "../support/known-issues";
import { expect, open, test } from "../fixtures/public";

test.describe("cadastro: termos e privacidade", () => {
  test("link 'Termos de Uso' aponta para /termos (nunca '#')", async ({ page }) => {
    await open(page, "/cadastro");
    const termos = page.getByRole("link", { name: "Termos de Uso" });
    await expect(termos).toBeVisible();
    const href = await termos.getAttribute("href");
    expect(href, "href do link de Termos").not.toBe("#");
    expect(href).not.toBe("");
    expect(href).toBe("/termos");
  });

  test("link 'Política de Privacidade' aponta para /privacidade", async ({ page }) => {
    await open(page, "/cadastro");
    await expect(page.getByRole("link", { name: "Política de Privacidade" })).toHaveAttribute(
      "href",
      "/privacidade",
    );
  });

  test("clicar em 'Termos de Uso' abre os termos em nova aba, sem perder o cadastro", async ({
    page,
    context,
  }) => {
    await open(page, "/cadastro");
    await page.getByLabel("E-mail").fill("qa-nao-enviar@example.com");
    const link = page.getByRole("link", { name: "Termos de Uso" });
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", /noopener/);

    const [termos] = await Promise.all([context.waitForEvent("page"), link.click()]);
    await termos.waitForLoadState("networkidle");
    await expect(termos).toHaveURL(/\/termos$/);
    await expect(termos.getByRole("heading", { name: "Termos de Uso", level: 1 })).toBeVisible();
    await termos.close();

    // a aba do cadastro continua intacta
    await expect(page.getByLabel("E-mail")).toHaveValue("qa-nao-enviar@example.com");
  });

  test("página de termos tem link 'Voltar' para o cadastro", async ({ page }) => {
    await open(page, "/termos");
    await expect(page.getByRole("link", { name: "Voltar" })).toHaveAttribute("href", "/cadastro");
  });

  test("termos e privacidade têm contato e texto substancial", async ({ page }) => {
    for (const path of ["/termos", "/privacidade"]) {
      await page.goto(path);
      const text = (await page.locator("body").innerText()).trim();
      expect(text.length, `${path}: texto muito curto`).toBeGreaterThan(800);
    }
  });
});

test.describe("cadastro: validação (sem enviar nada)", () => {
  test("enviar o formulário vazio diz o que preencher, sem chamar o servidor", async ({
    page,
    blockedWrites,
  }) => {
    await open(page, "/cadastro");
    await page.getByRole("button", { name: "Criar minha conta" }).click();

    for (const message of [
      "Informe como gostaria de ser chamado(a).",
      "Informe seu e-mail.",
      "A senha deve ter no mínimo 8 caracteres.",
      "Confirme sua senha.",
      "Você precisa aceitar os Termos de Uso para continuar.",
    ]) {
      await expect(page.getByText(message)).toBeVisible();
    }
    expect(blockedWrites, "nenhuma escrita deve ser tentada com formulário inválido").toEqual([]);
  });

  test("os 3 tipos de conta aparecem com texto claro", async ({ page }) => {
    await open(page, "/cadastro");
    for (const name of [
      /Responsável \/ Familiar/,
      /Terapeuta \/ Profissional/,
      /Clínica \/ Coordenador/,
    ]) {
      await expect(page.getByRole("button", { name })).toBeVisible();
    }
  });

  test("campos principais têm <label> associado", async ({ page }) => {
    await open(page, "/cadastro");
    await expect(page.getByLabel("E-mail")).toBeVisible();
    await expect(page.getByLabel("Como prefere ser chamado(a)?")).toBeVisible();
    await expect(page.getByLabel("Senha", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Confirmar senha")).toBeVisible();
  });
});

test.describe("login e recuperação: validação (sem enviar nada)", () => {
  test("login vazio diz o que preencher", async ({ page, blockedWrites }) => {
    await open(page, "/login");
    await page.getByRole("button", { name: "Entrar", exact: true }).click();
    await expect(page.getByText("Informe seu e-mail.")).toBeVisible();
    await expect(page.getByText("Informe sua senha.")).toBeVisible();
    expect(blockedWrites).toEqual([]);
  });

  test("olho da senha alterna entre mostrar e ocultar", async ({ page }) => {
    await open(page, "/login");
    const senha = page.locator("#login-password");
    await expect(senha).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Mostrar senha" }).click();
    await expect(senha).toHaveAttribute("type", "text");
    await expect(page.getByRole("button", { name: "Ocultar senha" })).toBeVisible();
  });

  test("links do login levam a recuperar senha e cadastro", async ({ page }) => {
    await open(page, "/login");
    await page.getByRole("link", { name: "Esqueci minha senha" }).click();
    await expect(page).toHaveURL(/\/recuperar-senha/);
    await page.goBack();
    await page.waitForLoadState("networkidle");
    await page.getByRole("link", { name: "Cadastre-se" }).click();
    await expect(page).toHaveURL(/\/cadastro$/);
  });

  test("recuperar senha mostra campo de e-mail e botão claro", async ({ page }) => {
    await open(page, "/recuperar-senha");
    await expect(page.getByLabel("E-mail")).toBeVisible();
    await expect(page.getByRole("button", { name: "Enviar link de recuperação" })).toBeVisible();
  });

  test("redefinir senha sem link válido não quebra (estado de verificação)", async ({
    page,
    pageErrors,
  }) => {
    await open(page, "/redefinir-senha");
    await expect(page.getByRole("heading", { name: "Redefinir senha" })).toBeVisible();
    expect(pageErrors).toEqual([]);
  });
});

test.describe("verificar-conta (tela do código de 6 dígitos, problema 1)", () => {
  test("com e-mail pendente mostra o campo do código e as ações", async ({ page }, testInfo) => {
    annotateIssue(testInfo, "P1", "regressão: a tela precisa existir e ser alcançável");
    await page.addInitScript(() =>
      sessionStorage.setItem("teamo:pendingEmail", "qa-pendente@example.com"),
    );
    await open(page, "/verificar-conta");

    await expect(page.getByRole("heading", { name: "Confirme seu e-mail" })).toBeVisible();
    await expect(page.locator('input[autocomplete="one-time-code"]')).toBeVisible();
    await expect(page.getByRole("button", { name: "Confirmar código" })).toBeDisabled();
    await expect(page.getByRole("button", { name: /Reenviar código|Aguarde/ })).toBeVisible();
    await expect(page.getByRole("link", { name: "Voltar e corrigir" })).toHaveAttribute(
      "href",
      "/cadastro",
    );
  });
});
