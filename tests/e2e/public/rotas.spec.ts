import { annotateIssue } from "../support/known-issues";
import { expect, PUBLIC_ROUTES, test } from "../fixtures/public";

/**
 * Páginas públicas: respondem 200, mostram o título esperado, sem erro de JavaScript,
 * sem violação de CSP e sem tentar escrever nada ao carregar.
 */
for (const route of PUBLIC_ROUTES) {
  test(`rota ${route.path} carrega sem erros`, async ({
    page,
    blockedWrites,
    pageErrors,
    cspViolations,
  }) => {
    const response = await page.goto(route.path, { waitUntil: "networkidle" });
    expect(response?.status(), `status HTTP de ${route.path}`).toBe(200);

    await expect(page.getByRole("heading", { name: route.heading }).first()).toBeVisible();
    await expect(page, "título da aba preenchido").toHaveTitle(/\S/);

    expect(pageErrors, "erros de JavaScript na página").toEqual([]);
    expect(cspViolations, "violações de CSP no console").toEqual([]);
    expect(blockedWrites, "página pública tentou escrever ao carregar").toEqual([]);
  });
}

test("raiz '/' leva a pessoa deslogada ao /login", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
});

test("raiz '/' deveria mostrar uma página de apresentação (landing)", async ({
  page,
}, testInfo) => {
  // Problema 10: hoje '/' só redireciona para /login (src/routes/index.tsx).
  // Depende de decisão de produto; se a decisão for manter o redirecionamento, remover este teste.
  test.fail(true, "P10: sem landing em '/' (decisão de produto pendente)");
  annotateIssue(testInfo, "P10", "src/routes/index.tsx");
  await page.goto("/");
  const redirected = await page.waitForURL(/\/login$/, { timeout: 5_000 }).then(
    () => true,
    () => false,
  );
  expect(redirected, "'/' redirecionou para /login em vez de mostrar uma landing").toBe(false);
});

test("rota inexistente responde 404 e não quebra", async ({ page }) => {
  const response = await page.goto("/qa-rota-que-nao-existe");
  expect(response?.status()).toBe(404);
});

/** Rotas protegidas: sem sessão, mandam para o /login (e nenhuma dá 404 - problema 5). */
const PROTECTED = [
  "/dashboard",
  "/agenda",
  "/registros",
  "/documentos",
  "/profissionais",
  "/compartilhamentos",
  "/busca",
  "/perfil",
  "/evolucao",
  "/cuidado-compartilhado/qa",
];
for (const path of PROTECTED) {
  test(`rota protegida ${path} redireciona para /login sem sessão`, async ({
    page,
    blockedWrites,
  }) => {
    const response = await page.goto(path, { waitUntil: "networkidle" });
    expect(response?.status(), `status HTTP de ${path}`).toBeLessThan(400);
    await expect(page).toHaveURL(/\/login/);
    expect(blockedWrites).toEqual([]);
  });
}
