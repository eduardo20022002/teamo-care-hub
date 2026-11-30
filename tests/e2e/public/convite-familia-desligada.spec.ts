// S5/C2: com VITE_FAMILIA_CLINICA_MODO desligada (produção), a
// rota /convite-familia é inerte: não guarda o token, não chama o servidor e o
// Início não redireciona. Roda no build padrão da suíte pública (sem a variável).
import { expect, test } from "@playwright/test";

const TOKEN = "Abcdefghijklmnopqrstuvwxyz0123456789_-ABCDE"; // formato válido, fictício

// INT-2: o staging roda com a variável ligada (modo "servidor"); ao testar
// contra ele, passe E2E_FAMILIA_LIGADA=1 e esta suíte é pulada.
test.skip(
  !!process.env.VITE_FAMILIA_CLINICA_MODO || process.env.E2E_FAMILIA_LIGADA === "1",
  "Só no build sem a variável (funcionalidade desligada)",
);

test("convite-familia desligado: sem token guardado, sem chamada ao servidor", async ({ page }) => {
  const chamadas: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("_serverFn") || r.url().includes(":54321")) chamadas.push(r.url());
  });
  await page.goto(`/convite-familia/${TOKEN}`);
  await expect(page.getByText("Não encontramos esta página.")).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("teamo:pendingFamilyInvite"))).toBeNull();
  expect(chamadas.filter((u) => u.includes("_serverFn"))).toEqual([]);
  await expect(page.getByRole("link", { name: "Entrar" })).toHaveCount(0);
});

test("token guardado por versão antiga não gera redirecionamento no login", async ({ page }) => {
  await page.goto("/login");
  await page.evaluate((t) => sessionStorage.setItem("teamo:pendingFamilyInvite", t), TOKEN);
  await page.goto("/login");
  await expect(page).toHaveURL(/\/login/);
  await expect(page).not.toHaveURL(/convite-familia/);
});

test("protótipo fica escondido sem a variável", async ({ page }) => {
  await page.goto("/prototipo/familia-clinica");
  await expect(page.getByTestId("prototipo-selo")).toHaveCount(0);
});
