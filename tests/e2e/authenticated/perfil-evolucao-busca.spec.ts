import { qa } from "../support/env";
import { annotateIssue } from "../support/known-issues";
import { AppMenu, DashboardPage } from "../support/pages/app";
import { BuscaPage } from "../support/pages/flows";
import { expect, test } from "../fixtures/auth";

test.describe("perfil, evolução e busca", () => {
  test("menu da conta tem 'Meu perfil' e abre a página", async ({ app: page }, testInfo) => {
    annotateIssue(testInfo, "P10", "menu sem Perfil no ambiente de testes antigo");
    const menu = new AppMenu(page);
    await menu.open();
    await menu.item("Meu perfil").click();
    await expect(page).toHaveURL(/\/perfil/);
    await expect(page.getByRole("heading", { name: "Meu perfil", level: 1 })).toBeVisible();
  });

  test("edita o nome no perfil com dado 'QA'", async ({ app: page }) => {
    await page.goto("/perfil", { waitUntil: "networkidle" });
    await page
      .getByRole("button", { name: /^(Editar|\+ Adicionar)$/ })
      .first()
      .click();
    await expect(page.getByRole("dialog").getByText("Editar nome")).toBeVisible();
    await page.locator("#edit-field").fill(qa("Responsável"));
    await page.getByRole("button", { name: "Salvar", exact: true }).click();
    await expect(page.getByText("Perfil atualizado.")).toBeVisible();
  });

  test("/evolucao existe (não dá 404)", async ({ app: page }) => {
    const response = await page.goto("/evolucao", { waitUntil: "networkidle" });
    expect(response?.status()).toBeLessThan(400);
    await expect(page.getByRole("heading", { name: "Evolução", level: 1 })).toBeVisible();
  });

  test("linha do tempo não aparece como 'EM BREVE' sem explicação", async ({
    app: page,
  }, testInfo) => {
    annotateIssue(testInfo, "P10", "relatório: 'Linha do tempo - EM BREVE'");
    await page.goto("/evolucao", { waitUntil: "networkidle" });
    await expect(page.locator("body")).not.toContainText(/EM BREVE/i);
  });

  test("busca pelo ícone do painel leva a /busca com a consulta", async ({ app: page }) => {
    await new DashboardPage(page).open();
    await page.getByRole("button", { name: "Buscar no histórico" }).click();
    await page.getByPlaceholder("Buscar no histórico…").fill("QA");
    await page.keyboard.press("Enter");

    await expect(page).toHaveURL(/\/busca\?q=QA/);
    const busca = new BuscaPage(page);
    await expect(busca.heading()).toBeVisible();
    await expect(
      page
        .getByText(/resultado.* encontrado|Nenhum resultado encontrado|Nada por aqui ainda/)
        .first(),
    ).toBeVisible();
  });

  test("busca direta mostra o campo de busca e os filtros de tipo", async ({ app: page }) => {
    await page.goto("/busca?q=QA", { waitUntil: "networkidle" });
    const busca = new BuscaPage(page);
    await expect(busca.searchInput()).toBeVisible();
    for (const filtro of ["Tudo", "Registros", "Documentos"]) {
      await expect(
        page.getByRole("button", { name: new RegExp(`^${filtro}`) }).first(),
      ).toBeVisible();
    }
  });
});
