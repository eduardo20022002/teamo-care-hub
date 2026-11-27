import { formatFindings, seriousViolations } from "../support/a11y";
import { annotateIssue } from "../support/known-issues";
import { expectTouchTarget } from "../support/touch";
import {
  AGENDA_TYPES,
  AgendaPage,
  DocumentosPage,
  ProfissionaisPage,
  RegistrosPage,
} from "../support/pages/flows";
import { headerButtonByText } from "../support/pages/app";
import { expect, test } from "../fixtures/auth";

/** Regras axe que cobrem "botão/campo sem nome acessível" (problemas 7 e 10). */
const NAME_RULES = [
  "button-name",
  "aria-toggle-field-name",
  "aria-input-field-name",
  "label",
  "select-name",
  "link-name",
];

const PAGES = [
  "/dashboard",
  "/registros",
  "/documentos",
  "/profissionais",
  "/agenda",
  "/busca?q=QA",
  "/perfil",
  "/compartilhamentos",
];

test.describe("botões só de ícone e campos com nome acessível (P7 / P10)", () => {
  for (const path of PAGES) {
    test(`${path}: sem botão ou campo sem nome acessível`, async ({ app: page }, testInfo) => {
      annotateIssue(
        testInfo,
        "P7",
        "relatório: button-name crítico em /registros, /documentos, /profissionais, /busca",
      );
      await page.goto(path, { waitUntil: "networkidle" });
      const findings = await seriousViolations(page, { rules: NAME_RULES });
      expect(findings, `${path}\n${formatFindings(findings)}`).toEqual([]);
    });
  }

  test("formulário da agenda: inputs com <label> e switches com nome, em todos os tipos", async ({
    app: page,
  }, testInfo) => {
    annotateIssue(testInfo, "P10", "inputs da agenda sem <label>");
    annotateIssue(
      testInfo,
      "P7",
      "switches de lembrete/contínuo sem nome (MedicacaoFields, TerapiaFields, ConsultaFields)",
    );
    const agenda = new AgendaPage(page);
    await agenda.open();
    const all: string[] = [];
    for (const type of AGENDA_TYPES) {
      await agenda.openForm(type.label);
      const findings = await seriousViolations(page, {
        rules: NAME_RULES,
        include: '[role="dialog"]',
      });
      if (findings.length) all.push(`## ${type.label}\n${formatFindings(findings)}`);
      await page.keyboard.press("Escape");
      await page
        .getByRole("button", { name: "Cancelar" })
        .click({ timeout: 2_000 })
        .catch(() => undefined);
    }
    expect(all, all.join("\n")).toEqual([]);
  });

  test("formulários de registro, documento e profissional: ícones com nome", async ({
    app: page,
  }, testInfo) => {
    annotateIssue(
      testInfo,
      "P7",
      "botões de intensidade/qualidade do sono, X do Sheet em inglês, X duplicado do profissional",
    );
    const all: string[] = [];

    const registros = new RegistrosPage(page);
    await registros.open();
    await registros.newButton().click();
    await page.getByRole("button", { name: /^Sono/ }).click();
    all.push(...(await collect(page, "registro de sono")));
    await page.keyboard.press("Escape");

    const documentos = new DocumentosPage(page);
    await documentos.open();
    await documentos.addButton().click();
    all.push(...(await collect(page, "novo documento")));
    await page.keyboard.press("Escape");

    const profissionais = new ProfissionaisPage(page);
    await profissionais.open();
    await profissionais.addButton().click();
    all.push(...(await collect(page, "novo profissional")));

    expect(all, all.join("\n")).toEqual([]);
  });
});

async function collect(page: import("@playwright/test").Page, label: string): Promise<string[]> {
  const findings = await seriousViolations(page, { rules: NAME_RULES, include: '[role="dialog"]' });
  return findings.length ? [`## ${label}\n${formatFindings(findings)}`] : [];
}

test.describe("axe completo (WCAG 2.2 AA, serious/critical) nas telas logadas", () => {
  for (const path of PAGES) {
    test(`${path}: sem violações serious/critical`, async ({ app: page }, testInfo) => {
      annotateIssue(
        testInfo,
        "A11Y_CONTRASTE_CADASTRO",
        "relatório: contraste em dashboard, agenda, documentos e compartilhamentos",
      );
      await page.goto(path, { waitUntil: "networkidle" });
      const findings = await seriousViolations(page);
      expect(findings, `${path}\n${formatFindings(findings)}`).toEqual([]);
    });
  }
});

test.describe("alvos de toque >= 44 px (P6)", () => {
  test("painel: notificações, menu e busca", async ({ app: page }, testInfo) => {
    annotateIssue(testInfo, "P6", "ícones de 32-36 px");
    await expectTouchTarget(page.getByRole("button", { name: "Notificações" }), "Notificações");
    await expectTouchTarget(page.getByRole("button", { name: "Menu", exact: true }), "Menu");
    await expectTouchTarget(
      page.getByRole("button", { name: "Buscar no histórico" }),
      "Buscar no histórico",
    );
  });

  test("agenda: filtrar, novo compromisso e Hoje/Semana/Mês", async ({ app: page }, testInfo) => {
    annotateIssue(testInfo, "P6", "Hoje/Semana/Mês com 32 px; dias da semana 'S S Q Q'");
    await new AgendaPage(page).open();
    await expectTouchTarget(page.getByRole("button", { name: "Filtrar" }), "Filtrar");
    await expectTouchTarget(
      page.getByRole("button", { name: "Novo compromisso" }),
      "Novo compromisso",
    );
    for (const view of ["Hoje", "Semana", "Mês"]) {
      await expectTouchTarget(
        page.getByRole("button", { name: view, exact: true }),
        `visão ${view}`,
      );
    }
  });

  test("diário, documentos e profissionais: botões do cabeçalho", async ({
    app: page,
  }, testInfo) => {
    annotateIssue(testInfo, "P6", "ícones de 32-36 px");
    await new RegistrosPage(page).open();
    await expectTouchTarget(page.getByRole("button", { name: "Novo registro" }), "Novo registro");
    await expectTouchTarget(
      page.getByRole("button", { name: "Buscar registros" }),
      "Buscar registros",
    );
    await new DocumentosPage(page).open();
    await expectTouchTarget(headerButtonByText(page, "Adicionar"), "Adicionar documento");
    await new ProfissionaisPage(page).open();
    await expectTouchTarget(headerButtonByText(page, "Cadastrar"), "Cadastrar profissional");
  });
});

test.describe("linguagem de mãe, sem jargão clínico (P9)", () => {
  const JARGAO =
    /Registrar atendimento|Conduta|Você tem nenhum compromisso|Rotina d[oa] (Criança|Crianca)\b/;
  for (const path of ["/dashboard", "/registros", "/agenda", "/perfil"]) {
    test(`${path}: sem jargão clínico nem gramática errada`, async ({ app: page }, testInfo) => {
      annotateIssue(
        testInfo,
        "P9",
        "src/lib/agenda/format.ts:128; 'Registrar atendimento'; 'Conduta'",
      );
      await page.goto(path, { waitUntil: "networkidle" });
      const body = await page.locator("body").innerText();
      expect(body.match(JARGAO)?.[0] ?? null, `termo encontrado em ${path}`).toBeNull();
    });
  }
});
