// Fatia 1, parte C: telas da família (T6, T10, T11, T12) no protótipo navegável.
// Roda só com o build em modo protótipo:
//   VITE_FAMILIA_CLINICA_MODO=prototipo E2E_FAMILIA_PROTOTIPO=1 npx playwright test tests/e2e/public/familia-clinica-prototipo.spec.ts
// Sem rede, sem banco: dados fictícios "QA" em memória.
import { expect, test, type Page } from "@playwright/test";
import { formatFindings, seriousViolations } from "../support/a11y";
import { expectTouchTarget } from "../support/touch";

test.skip(
  process.env.E2E_FAMILIA_PROTOTIPO !== "1",
  "Precisa do build com VITE_FAMILIA_CLINICA_MODO=prototipo",
);

const SHOTS = process.env.E2E_SHOTS_DIR;

async function abrir(page: Page, tela: string, cenario = "valido") {
  await page.goto(`/prototipo/familia-clinica?tela=${tela}&cenario=${cenario}`);
  await expect(page.getByTestId("prototipo-selo").first()).toBeVisible();
}

async function semViolacoes(page: Page) {
  const v = await seriousViolations(page);
  expect(v, formatFindings(v)).toEqual([]);
}

async function semRolagemHorizontal(page: Page) {
  const largura = await page.evaluate(() => document.documentElement.scrollWidth);
  const viewport = page.viewportSize()!.width;
  expect(largura).toBeLessThanOrEqual(viewport);
}

async function print(page: Page, nome: string, projeto: string) {
  if (SHOTS && projeto === "mobile")
    await page.screenshot({ path: `${SHOTS}/${nome}.png`, fullPage: true });
}

test.describe("T6 - aceite do convite com consentimento", () => {
  test("nenhuma opção pré-marcada; aceita só a caixa 1 e escolhe a criança", async ({
    page,
  }, info) => {
    await abrir(page, "convite");
    await expect(
      page.getByRole("heading", { name: "A Clínica QA quer se conectar com você" }),
    ).toBeVisible();
    for (const bloco of [
      "O que a clínica vai mostrar para você",
      "O que a clínica vai ver da sua conta",
      "O que a clínica não vai ver",
    ]) {
      await expect(page.getByRole("heading", { name: bloco })).toBeVisible();
    }
    await expect(
      page.getByText("Você pode desfazer a conexão quando quiser, em Menu > Quem acompanha."),
    ).toBeVisible();

    const caixa = page.getByTestId("caixa-vinculo");
    await expect(caixa).not.toBeChecked();
    const aceitar = page.getByTestId("aceitar");
    await expect(aceitar).toHaveAttribute("aria-disabled", "true");
    await expect(aceitar).toHaveAccessibleDescription(/Marque a primeira caixa para continuar/);
    await semViolacoes(page);
    await semRolagemHorizontal(page);
    await print(page, "t6-consentimento", info.project.name);

    // aria-disabled (não disabled): continua focável e explica o motivo ao tocar.
    await aceitar.click({ force: true });
    await expect(page.getByText("Marque a primeira caixa para continuar.")).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "A Clínica QA quer se conectar com você" }),
    ).toBeVisible();

    await caixa.check();
    await expect(aceitar).toHaveAttribute("aria-disabled", "false");
    await expectTouchTarget(page.locator("label", { has: caixa }), "linha da caixa");
    await expectTouchTarget(aceitar, "Aceitar e continuar");
    await aceitar.click();

    await expect(
      page.getByRole("heading", { name: "Qual criança a Clínica QA atende?" }),
    ).toBeVisible();
    const opcoes = page.getByTestId("opcao-crianca");
    await expect(opcoes).toHaveCount(3);
    for (const o of await opcoes.all()) await expect(o).toHaveAttribute("aria-checked", "false");
    await page.getByTestId("conectar").click();
    await expect(page.getByText("Escolha a criança na lista.")).toBeVisible();
    await semViolacoes(page);
    await print(page, "t6-escolher-crianca", info.project.name);

    await page.getByRole("radio", { name: /Criança QA 1/ }).click();
    await page.getByTestId("conectar").click();
    await expect(
      page.getByRole("heading", { name: "Tudo pronto. A Clínica QA está conectada." }),
    ).toBeVisible();
    await print(page, "t6-pronto", info.project.name);
  });

  test("termo completo abre sem sair da tela", async ({ page }) => {
    await abrir(page, "convite");
    await page.getByRole("button", { name: /Ler o termo completo/ }).click();
    await expect(page.getByRole("dialog")).toContainText("TERMO DE CONEXÃO COM A CLÍNICA");
    await semViolacoes(page);
  });

  const erros: Array<[string, RegExp]> = [
    ["vencido", /Este convite venceu\. Peça um novo à Clínica QA\./],
    ["outro_email", /Este convite foi enviado para a\*\*\*@example\.com/],
    ["usado", /Este convite já foi aceito/],
    ["cuidador", /Só quem cadastrou a criança no app pode aceitar/],
  ];
  for (const [cenario, texto] of erros) {
    test(`estado ${cenario}`, async ({ page }, info) => {
      await abrir(page, "convite", cenario);
      await expect(page.getByText(texto)).toBeVisible();
      await expect(page.getByTestId("caixa-vinculo")).toHaveCount(0);
      // Design R4: toda tela sem ação tem saída.
      await expect(page.getByTestId("ir-inicio")).toBeVisible();
      if (cenario === "vencido") {
        // Design R4: telefone vira botão de ligar.
        await expect(page.getByRole("link", { name: "Ligar para a Clínica QA" })).toHaveAttribute(
          "href",
          "tel:8100000000",
        );
        await expect(page.getByText("clinica@teamo.com.br")).toHaveCount(0);
      }
      await semViolacoes(page);
      await print(page, `t6-${cenario}`, info.project.name);
    });
  }

  test("E5: falha de rede mantém a escolha e oferece tentar de novo", async ({ page }) => {
    await abrir(page, "convite", "falha_rede");
    await page.getByTestId("caixa-vinculo").check();
    await page.getByTestId("aceitar").click();
    await page.getByRole("radio", { name: /Criança QA 2/ }).click();
    await page.getByTestId("conectar").click();
    await expect(page.getByRole("alert")).toContainText("Sua escolha não foi perdida");
    await expect(page.getByRole("radio", { name: /Criança QA 2/ })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    await expect(page.getByTestId("conectar")).toHaveText("Tentar de novo");
  });
});

test.describe("T10 - cartão da clínica no Início", () => {
  test("mostra a clínica, a próxima sessão e confirma as 3 do dia", async ({ page }, info) => {
    await abrir(page, "inicio");
    const cartoes = page.getByTestId("cartao-clinica");
    await expect(cartoes).toHaveCount(2);
    await expect(cartoes.first()).toContainText("Clínica que acompanha Criança QA 2");
    const qa1 = cartoes.filter({ hasText: "Criança QA 1" });
    await expect(qa1).toContainText(/3 sessões/);
    await expect(page.locator("main")).not.toContainText(/saldo|guia|R\$|senha/i);
    await semViolacoes(page);
    await semRolagemHorizontal(page);
    await print(page, "t10-inicio", info.project.name);

    await qa1.getByRole("button", { name: "Confirmar as 3" }).click();
    await expect(qa1.getByRole("button", { name: /Confirmar as/ })).toHaveCount(0);
    await qa1.getByRole("button", { name: "Ver uma por uma" }).click();
    await expect(qa1.getByText("Confirmada")).toHaveCount(3);
  });

  test("falha ao confirmar não marca como confirmada (UX-F3-06)", async ({ page }) => {
    await abrir(page, "inicio");
    await page.getByText("Controles do protótipo").click();
    await page.getByLabel("Simular falha de rede ao salvar").check();
    const qa2 = page.getByTestId("cartao-clinica").filter({ hasText: "Criança QA 2" });
    await qa2.getByRole("button", { name: "Confirmar presença" }).click();
    await expect(qa2.getByRole("alert")).toContainText("ligue para a clínica: (81) 0000-0000");
    await expect(qa2.getByRole("button", { name: "Confirmar presença" })).toBeVisible();
  });

  test("clínica desfez: aviso único e o cartão some", async ({ page }) => {
    await abrir(page, "inicio");
    await page.getByText("Controles do protótipo").click();
    await page.getByRole("button", { name: "Simular: a clínica desfez a conexão" }).click();
    await expect(
      page
        .getByText("A Clínica QA encerrou a conexão. Seus dados e documentos continuam com você.")
        .first(),
    ).toBeVisible();
    await expect(page.getByTestId("cartao-clinica")).toHaveCount(0);
  });
});

test.describe("T11 - sessões da clínica na agenda", () => {
  test("etiqueta, local, status e regra de aviso mínimo antes de enviar", async ({
    page,
  }, info) => {
    await abrir(page, "agenda");
    const itens = page.getByTestId("sessao-clinica");
    await expect(itens.first()).toBeVisible();
    await expect(itens.first()).toContainText("Clínica QA");
    await expect(page.getByText("Em casa")).toBeVisible();
    await expect(page.getByText("A clínica cancelou")).toBeVisible();
    await expect(page.getByText("Reposição: a clínica vai propor um novo horário.")).toBeVisible();
    await semViolacoes(page);
    await semRolagemHorizontal(page);
    await print(page, "t11-agenda", info.project.name);

    const em3h = itens.filter({ hasText: "TO com Carla" }).filter({ hasText: "Criança QA 2" });
    await expectTouchTarget(
      em3h.getByRole("button", { name: "Não vamos poder ir" }),
      "Não vamos poder ir",
    );
    await em3h.getByRole("button", { name: "Não vamos poder ir" }).click();
    const dialogo = page.getByRole("dialog");
    await expect(dialogo).toContainText("Avisar a Clínica QA");
    // Sessão de teste no próximo dia útil, 8h (Design R4): prazo de 24 h ou, no
    // fim de semana, em dias.
    await expect(dialogo.getByTestId("regra-aviso-resumo")).toContainText(
      /pede aviso com (24 horas|\d dias)/,
    );
    await dialogo.getByRole("radio", { name: "Criança doente" }).click();
    await dialogo.getByLabel("Quer deixar um recado? (opcional)").fill("Febre desde ontem.");
    await semViolacoes(page);
    await print(page, "t11-avisar-falta", info.project.name);
    await dialogo.getByRole("button", { name: "Avisar a clínica" }).click();

    // A regra aparece ANTES de enviar (UX52-T11-01).
    await expect(dialogo.getByTestId("regra-aviso-minimo")).toContainText(
      /A Clínica QA pede aviso com (24 horas|\d dias)\. Avisando agora, a falta pode contar como sem aviso\. Quer avisar mesmo assim\?/,
    );
    await print(page, "t11-regra-aviso-minimo", info.project.name);
    await dialogo.getByRole("button", { name: "Avisar a clínica" }).click();
    await expect(page.getByText("Pronto, a clínica foi avisada.").first()).toBeVisible();
    await expect(em3h).toContainText("Vocês avisaram que não vão");
  });
});

test.describe("T12 - desfazer conexão", () => {
  test("família: clínica listada em Quem acompanha e desfaz em até 3 toques", async ({
    page,
  }, info) => {
    await abrir(page, "quem");
    const item = page.getByTestId("item-clinica").first();
    await expect(item).toContainText(/Clínica QA - conectada desde \d{2}\/\d{2}/);
    await item.getByRole("button", { name: "O que a clínica vê" }).click();
    await expect(item).toContainText("Seu diário, seus documentos e sua agenda pessoal");
    await semViolacoes(page);
    await semRolagemHorizontal(page);
    await print(page, "t12-quem-acompanha", info.project.name);

    await item.getByRole("button", { name: "Desfazer conexão" }).click();
    const alerta = page.getByRole("alertdialog");
    await expect(alerta).toContainText("Desfazer a conexão com a Clínica QA?");
    await expect(alerta).toContainText("a clínica guarda o histórico de atendimento");
    await semViolacoes(page);
    await print(page, "t12-desfazer-familia", info.project.name);
    await alerta.getByRole("button", { name: "Desfazer conexão" }).click();
    await expect(
      page.getByText("Conexão desfeita. A Clínica QA foi avisada.").first(),
    ).toBeVisible();
    await expect(page.getByTestId("item-clinica")).toHaveCount(1);
  });

  test("família: falha ao desfazer não mostra como desfeita", async ({ page }) => {
    await abrir(page, "quem");
    await page.getByText("Controles do protótipo").click();
    await page.getByLabel("Simular falha de rede ao salvar").check();
    await page
      .getByTestId("item-clinica")
      .first()
      .getByRole("button", { name: "Desfazer conexão" })
      .click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Desfazer conexão" }).click();
    await expect(page.getByRole("alertdialog").getByRole("alert")).toContainText(
      "A conexão continua ativa",
    );
    await expect(page.getByTestId("item-clinica")).toHaveCount(2);
  });

  test("clínica: motivo obrigatório", async ({ page }, info) => {
    await abrir(page, "clinica");
    await page.getByRole("button", { name: "Desfazer conexão" }).click();
    const alerta = page.getByRole("alertdialog");
    await expect(alerta).toContainText("Desfazer a conexão com a família de Criança QA 1?");
    await alerta.getByRole("button", { name: "Desfazer conexão" }).click();
    await expect(alerta).toContainText("Escolha o motivo para continuar.");
    await semViolacoes(page);
    await print(page, "t12-desfazer-clinica", info.project.name);
    await alerta.getByLabel("Motivo").selectOption("alta");
    await alerta.getByRole("button", { name: "Desfazer conexão" }).click();
    await expect(page.getByText("Conexão desfeita. A família foi avisada.").first()).toBeVisible();
  });
});
