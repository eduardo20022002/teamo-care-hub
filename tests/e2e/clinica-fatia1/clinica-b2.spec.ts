import { test as base } from "@playwright/test";
import { formatFindings, seriousViolations } from "../support/a11y";
import { E2E } from "../support/env";
import { expect, semRolagemHorizontal, testeDoPapel } from "./papeis";

// R4-B2: telas da clínica ligadas ao backend (parte A) e ajustes da revisão de
// Design (patches/R4/REVISAO-DESIGN.md, seção 4). Rodar contra um build local
// apontado para o TEAmo - Dev, com as contas qa-r4b-*.

const recepcao = testeDoPapel("recepcao");
const terapeuta = testeDoPapel("terapeuta");
const coordenacao = testeDoPapel("coordenacao");

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

// ─── Design 10: erro de login fica na tela ───────────────────────────────────
base("Design 10: erro de login fica visível depois de 10 s", async ({ page }, info) => {
  info.skip(!E2E.baseURL, "Defina E2E_BASE_URL (build ligado ao Supabase de testes).");
  await page.goto("/login", { waitUntil: "networkidle" });
  await page.locator("#login-email").fill("ninguem-r4b2@example.com");
  await page.locator("#login-password").fill("senha-errada-123");
  await page.getByRole("button", { name: "Entrar" }).click();
  const alerta = page.locator("#login-erro");
  await expect(alerta).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(10_500);
  await expect(alerta).toBeVisible();
  await page.locator("#login-password").fill("outra");
  await expect(alerta).toHaveCount(0);
});

// ─── axe por papel em todas as telas da clínica ──────────────────────────────
const ROTAS: Record<string, string[]> = {
  recepcao: ["/clinica", "/clinica/agenda", "/clinica/pacientes", "/clinica/pacientes/novo"],
  terapeuta: ["/clinica", "/clinica/agenda", "/clinica/pacientes"],
  coordenacao: ["/clinica", "/clinica/agenda", "/clinica/pacientes", "/clinica/pacientes/novo"],
};
const FIXTURES = { recepcao, terapeuta, coordenacao };

for (const [papel, rotas] of Object.entries(ROTAS)) {
  const t = FIXTURES[papel as keyof typeof FIXTURES];
  for (const rota of rotas) {
    t(`${papel} axe + 390 px + sem UUID: ${rota}`, async ({ app: page }, info) => {
      await page.goto(rota);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 15_000 });
      await page.waitForLoadState("networkidle");
      const achados = await seriousViolations(page);
      expect(achados, formatFindings(achados)).toEqual([]);
      const texto = await page.locator("main").innerText();
      expect(texto).not.toMatch(UUID);
      expect(texto).not.toMatch(/qa-r4b/i);
      if (info.project.name === "mobile") await semRolagemHorizontal(page);
      await page.screenshot({
        path: `test-results/b2-prints/${info.project.name}-${papel}${rota.replace(/\//g, "_")}.png`,
        fullPage: true,
      });
    });
  }
}

// ─── Design 5: saudação com o nome do perfil, data em minúsculas ─────────────
recepcao("Design 5: saudação com o nome do perfil, nunca o e-mail", async ({ app: page }) => {
  await page.goto("/clinica");
  const h1 = page.getByRole("heading", { level: 1 });
  await expect(h1).toHaveText(/^(Bom dia|Boa tarde|Boa noite), QA R4B Recepção\.$/);
  const sub = await page.locator("main p").first().innerText();
  expect(sub).toMatch(/^[A-ZÀ-Ú][a-zà-ú-]+, \d{1,2} de [a-zç]+ de \d{4}/);
  await expect(page.locator("header").first()).not.toContainText(/qa-r4b/i);
});

// ─── Design 6: "Requer atenção" é o primeiro bloco da coordenação ────────────
coordenacao("Design 6: Requer atenção vem antes da agenda de hoje", async ({ app: page }) => {
  await page.goto("/clinica");
  await expect(page.getByRole("heading", { name: "Requer atenção" })).toBeVisible();
  const titulos = await page.locator("main h2").allInnerTexts();
  expect(titulos[0]).toBe("Requer atenção");
});

// ─── Design 1 e 4: painel com hora, profissional e sala; status escrito ──────
recepcao(
  "Design 1/4: painel da sessão com hora, profissional e sala pelo nome",
  async ({ app: page }, info) => {
    const alvo = process.env.E2E_CLINICA_SESSAO_HOJE;
    const prof = process.env.E2E_CLINICA_TERAPEUTA_NOME;
    info.skip(!alvo || !prof, "Defina E2E_CLINICA_SESSAO_HOJE e E2E_CLINICA_TERAPEUTA_NOME.");
    const [crianca] = alvo!.split("|");
    await page.goto("/clinica/agenda");
    await expect(page.getByRole("heading", { level: 1, name: "Agenda" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    // Status escrito ao lado da hora (não só pela cor).
    await expect(page.locator("main")).toContainText(
      /\d{2}:\d{2} · \d+ min · (Agendada|Realizada|Falta)/,
    );
    await page
      .getByRole("button", { name: new RegExp(crianca) })
      .first()
      .click();
    const painel = page.getByRole("dialog");
    await expect(painel).toContainText(new RegExp(`${crianca} · 08:00-\\d{2}:\\d{2} · ${prof}`));
    await expect(painel).toContainText(/Sala: |Sala não informada/);
    expect(await painel.innerText()).not.toMatch(UUID);
    await page.screenshot({
      path: `test-results/b2-prints/${info.project.name}-painel-sessao.png`,
    });
  },
);

// ─── Falta com tipo e motivo, gravada no servidor, e Desfazer ────────────────
recepcao(
  "T9: falta avisada grava tipo e motivo; Desfazer volta para Agendada",
  async ({ app: page }, info) => {
    const alvo = process.env.E2E_CLINICA_SESSAO_HOJE;
    info.skip(!alvo, "Defina E2E_CLINICA_SESSAO_HOJE.");
    info.skip(info.project.name === "mobile", "Uma escrita por rodada basta; o fluxo é o mesmo.");
    const [crianca, hora] = alvo!.split("|");
    await page.goto("/clinica");
    await page
      .getByRole("button", { name: `Marcar que ${crianca} faltou à sessão das ${hora}` })
      .click();
    await page
      .getByRole("group", { name: "A família avisou antes?" })
      .getByRole("button", { name: "Sim, avisou" })
      .click();
    const motivo = page.getByRole("group", { name: "Qual foi o motivo?" });
    await expect(motivo).toBeVisible();
    await motivo.getByRole("button", { name: "Doença" }).click();
    const desfazer = page.getByRole("button", { name: new RegExp(`^Desfazer: ${crianca}`) });
    await expect(desfazer).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("alert")).toHaveCount(0);
    await page.screenshot({
      path: `test-results/b2-prints/${info.project.name}-falta-avisada.png`,
    });
    await desfazer.click();
    await expect(
      page.getByRole("button", { name: `Marcar que ${crianca} veio à sessão das ${hora}` }),
    ).toBeVisible({ timeout: 15_000 });
  },
);

// ─── Cadastro grava, convite gera /convite-familia/, arquivar limpa ──────────
coordenacao(
  "T3/T5: salvar paciente grava, convite gera o link /convite-familia/",
  async ({ app: page }, info) => {
    info.skip(info.project.name === "mobile", "Escrita feita uma vez por rodada (desktop).");
    test_timeout(info);
    const sufixo = String(Date.now()).slice(-5);
    const nome = `Criança QA B2 ${sufixo}`;
    await page.goto("/clinica/pacientes/novo");
    await page.getByLabel("Nome da criança").fill(nome);
    await page.getByLabel("Data de nascimento").fill("2020-03-10");
    await page.getByLabel("Diagnóstico ou hipótese").fill("Hipótese fictícia para teste");
    await page.getByRole("checkbox", { name: "ABA" }).check();
    await page.getByLabel("Nome do responsável").first().fill("Responsável QA B2");
    await page.getByLabel("Parentesco").first().fill("mae");
    await page.getByLabel("Celular").first().fill("(81) 90000-0000");
    await page.getByLabel("E-mail").first().fill(`qa-b2-resp-${sufixo}@example.com`);
    await page.getByRole("radio", { name: "Particular" }).check();
    await page.screenshot({
      path: `test-results/b2-prints/${info.project.name}-novo-paciente.png`,
      fullPage: true,
    });
    await page.getByRole("button", { name: "Salvar paciente" }).click();
    await expect(
      page.getByText("Paciente salvo. Quer marcar as sessões agora?").first(),
    ).toBeVisible({ timeout: 20_000 });
    await page
      .getByRole("button", { name: "Agora não" })
      .or(page.getByRole("link", { name: "Agora não" }))
      .first()
      .click();
    await expect(page.getByRole("heading", { level: 1, name: nome })).toBeVisible({
      timeout: 15_000,
    });

    await page.getByRole("tab", { name: "Família e acesso" }).click();
    await page.getByRole("button", { name: "Convidar família para o app" }).click();
    const dialogo = page.getByRole("dialog");
    await dialogo.getByRole("button", { name: "Criar convite" }).click();
    const link = dialogo.getByRole("textbox", { name: /Link do convite/ });
    await expect(link).toBeVisible({ timeout: 15_000 });
    await expect(link).toHaveValue(/\/convite-familia\/[A-Za-z0-9_-]{20,}$/);
    await expect(dialogo).toContainText(/Vale até \d{2}\/\d{2}\/\d{4}/);
    await page.screenshot({ path: `test-results/b2-prints/${info.project.name}-convite-link.png` });
    await dialogo.getByRole("button", { name: "Fechar" }).first().click();

    // Limpeza: arquivar (coordenação).
    await page.getByRole("tab", { name: "Resumo" }).click();
    await page.getByRole("button", { name: "Arquivar paciente" }).click();
    await page
      .getByRole("alertdialog")
      .or(page.getByRole("dialog"))
      .getByRole("button", { name: "Arquivar", exact: true })
      .click();
    await expect(page.getByText(/arquivad/i).first()).toBeVisible({ timeout: 15_000 });
  },
);

function test_timeout(info: import("@playwright/test").TestInfo) {
  info.setTimeout(120_000);
}
