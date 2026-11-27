import { formatFindings, seriousViolations } from "../support/a11y";
import { expectTouchTarget } from "../support/touch";
import { expect, semRolagemHorizontal, testeDoPapel } from "./papeis";

// Telas da clínica da fatia 1 (doc 52: T1, T2, T7, T8, T9). Seletores por papel
// e nome acessível. Critérios: UX52-T1-01..05, UX52-T8-0x (conflito), UX52-T9.

const recepcao = testeDoPapel("recepcao");
const terapeuta = testeDoPapel("terapeuta");
const coordenacao = testeDoPapel("coordenacao");

const menu = (page: import("@playwright/test").Page) =>
  page.getByRole("navigation", { name: "Menu da clínica" });

recepcao.describe("Recepção", () => {
  recepcao(
    "UX52-T1-01: vê Hoje, Agenda, Pacientes e Convênios (consulta) no menu",
    async ({ app: page }) => {
      await page.goto("/clinica");
      await expect(
        page.getByRole("heading", { level: 1, name: /^(Bom dia|Boa tarde|Boa noite)/ }),
      ).toBeVisible();
      const nav = menu(page);
      for (const item of ["Hoje", "Agenda", "Pacientes"]) {
        await expect(nav.getByRole("link", { name: item })).toBeVisible();
      }
      for (const fora of ["Equipe", "Avaliações", "Grupos", "Configurações"]) {
        await expect(nav.getByRole("link", { name: fora })).toHaveCount(0);
      }
      await expect(page.getByRole("heading", { name: "Agenda de hoje" })).toBeVisible();
      await expect(
        page.getByRole("link", { name: /^Sem confirmação\s*:\s*\d+\s+sess/ }),
      ).toBeVisible();
    },
  );

  recepcao(
    "UX52-T1-03: /clinica/equipe mostra a tela de sem permissão, sem dados",
    async ({ app: page }) => {
      await page.goto("/clinica/equipe");
      await expect(
        page.getByRole("heading", { name: "Esta tela não faz parte do seu acesso" }),
      ).toBeVisible();
      await expect(page.getByText("Seu acesso de recepção não inclui esta tela.")).toBeVisible();
      await expect(page.getByRole("link", { name: "Voltar para Hoje" })).toBeVisible();
      await expect(page.getByRole("heading", { name: /Equipe/ })).toHaveCount(0);
    },
  );

  recepcao(
    "UX52-T1-04: 390 px sem rolagem horizontal, barra inferior com alvos de 44 px",
    async ({ app: page }, info) => {
      info.skip(info.project.name !== "mobile", "Critério do celular (390 px).");
      for (const rota of ["/clinica", "/clinica/agenda", "/clinica/pacientes"]) {
        await page.goto(rota);
        await expect(menu(page)).toBeVisible();
        await semRolagemHorizontal(page);
      }
      await page.goto("/clinica");
      const nav = menu(page);
      for (const item of ["Hoje", "Agenda", "Pacientes"]) {
        await expectTouchTarget(nav.getByRole("link", { name: item }), `Barra inferior: ${item}`);
      }
      await expectTouchTarget(nav.getByRole("button", { name: "Mais" }), "Barra inferior: Mais");
      await expect(nav.getByRole("link", { name: "Hoje" })).toHaveAttribute("aria-current", "page");
    },
  );

  for (const rota of ["/clinica", "/clinica/agenda", "/clinica/pacientes"]) {
    recepcao(`axe: ${rota} sem violação serious ou critical`, async ({ app: page }) => {
      await page.goto(rota);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.waitForLoadState("networkidle");
      const achados = await seriousViolations(page);
      expect(achados, formatFindings(achados)).toEqual([]);
    });
  }

  recepcao("T7: nenhum UUID aparece na agenda", async ({ app: page }) => {
    await page.goto("/clinica/agenda");
    await expect(page.getByRole("heading", { level: 1, name: "Agenda" })).toBeVisible();
    await page.waitForLoadState("networkidle");
    const texto = await page.locator("main").innerText();
    expect(texto).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  });

  recepcao(
    "T8: o botão Novo agendamento abre o formulário com os campos do doc 52",
    async ({ app: page }, info) => {
      await page.goto("/clinica/agenda");
      await page.getByRole("button", { name: "Novo agendamento" }).first().click();
      const dialogo = page.getByRole("dialog", { name: "Novo agendamento" });
      await expect(dialogo).toBeVisible();
      await expect(dialogo.getByRole("combobox", { name: /Criança/ })).toBeVisible();
      await expect(dialogo.getByRole("combobox", { name: /Profissional/ })).toBeVisible();
      if (info.project.name === "mobile") {
        // Celular: Drawer em 3 passos (doc 52, T8).
        await expect(dialogo.getByText("Passo 1 de 3")).toBeVisible();
      } else {
        await expect(dialogo.getByRole("group", { name: "Onde" })).toBeVisible();
        await expect(dialogo.getByRole("group", { name: "Repetir" })).toBeVisible();
      }
    },
  );

  recepcao(
    "UX52-T9: Veio em 1 toque, Desfazer volta à sessão agendada",
    async ({ app: page }, info) => {
      const alvo = process.env.E2E_CLINICA_SESSAO_HOJE; // ex.: "Criança QA Ana|8h"
      info.skip(!alvo, "Defina E2E_CLINICA_SESSAO_HOJE com uma sessão agendada hoje.");
      const [crianca, hora] = alvo!.split("|");
      await page.goto("/clinica");
      const veio = page.getByRole("button", {
        name: `Marcar que ${crianca} veio à sessão das ${hora}`,
      });
      await expect(veio).toBeVisible();
      await expectTouchTarget(veio, "Botão Veio");
      await veio.click();
      const desfazer = page.getByRole("button", { name: new RegExp(`^Desfazer: ${crianca}`) });
      await expect(desfazer).toBeVisible();
      await expect(page.getByRole("status").filter({ hasText: "Presença marcada." })).toHaveCount(
        1,
      );
      await desfazer.click();
      await expect(
        page.getByRole("button", { name: `Marcar que ${crianca} veio à sessão das ${hora}` }),
      ).toBeVisible();
    },
  );

  recepcao(
    "UX52-T9: Faltou pergunta se a família avisou (2 toques), e Voltar não grava",
    async ({ app: page }, info) => {
      const alvo = process.env.E2E_CLINICA_SESSAO_HOJE;
      info.skip(!alvo, "Defina E2E_CLINICA_SESSAO_HOJE com uma sessão agendada hoje.");
      const [crianca, hora] = alvo!.split("|");
      await page.goto("/clinica");
      await page
        .getByRole("button", { name: `Marcar que ${crianca} faltou à sessão das ${hora}` })
        .click();
      const pergunta = page.getByRole("group", { name: "A família avisou antes?" });
      await expect(pergunta).toBeVisible();
      await expect(pergunta.getByRole("button", { name: "Sim, avisou" })).toBeVisible();
      await expect(pergunta.getByRole("button", { name: "Não avisou" })).toBeVisible();
      await pergunta.getByRole("button", { name: "Voltar" }).click();
      await expect(
        page.getByRole("button", { name: `Marcar que ${crianca} veio à sessão das ${hora}` }),
      ).toBeVisible();
    },
  );

  recepcao("T2: Pacientes com busca e aba Fila de espera", async ({ app: page }) => {
    await page.goto("/clinica/pacientes");
    await expect(page.getByRole("heading", { level: 1, name: "Pacientes" })).toBeVisible();
    await expect(page.getByRole("searchbox", { name: "Buscar por nome" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Em atendimento" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Fila de espera" })).toBeVisible();
    await expect(
      page
        .getByRole("link", { name: "Novo paciente" })
        .or(page.getByRole("button", { name: "Novo paciente" }))
        .first(),
    ).toBeVisible();
  });
});

terapeuta.describe("Terapeuta", () => {
  terapeuta("UX52-T1-02: vê 'Minha agenda de hoje' e não agenda", async ({ app: page }) => {
    await page.goto("/clinica");
    await expect(page.getByRole("heading", { name: "Minha agenda de hoje" })).toBeVisible();
    await expect(menu(page).getByRole("link", { name: "Equipe" })).toHaveCount(0);
    await page.goto("/clinica/agenda");
    await expect(page.getByRole("heading", { level: 1, name: "Agenda" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Novo agendamento" })).toHaveCount(0);
  });

  terapeuta("T2: sem a aba Fila de espera e sem Novo paciente", async ({ app: page }) => {
    await page.goto("/clinica/pacientes");
    await expect(page.getByRole("heading", { level: 1, name: "Pacientes" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "Fila de espera" })).toHaveCount(0);
    await expect(page.getByRole("link", { name: "Novo paciente" })).toHaveCount(0);
    await page.goto("/clinica/pacientes/novo");
    await expect(
      page.getByRole("heading", { name: "Esta tela não faz parte do seu acesso" }),
    ).toBeVisible();
  });
});

coordenacao.describe("Coordenação", () => {
  coordenacao(
    "T1: vê Requer atenção e os itens de gestão; Grupos fora do menu",
    async ({ app: page }, info) => {
      await page.goto("/clinica");
      await expect(page.getByRole("heading", { name: "Requer atenção" })).toBeVisible();
      if (info.project.name === "desktop") {
        for (const item of ["Hoje", "Agenda", "Pacientes", "Convênios", "Avaliações", "Equipe"]) {
          await expect(menu(page).getByRole("link", { name: item })).toBeVisible();
        }
      } else {
        await menu(page).getByRole("button", { name: "Mais" }).click();
        const mais = page.getByRole("navigation", { name: "Mais opções da clínica" });
        for (const item of ["Convênios", "Avaliações", "Equipe"]) {
          await expect(mais.getByRole("link", { name: item })).toBeVisible();
        }
      }
      await expect(page.getByRole("link", { name: "Grupos" })).toHaveCount(0);
    },
  );
});

coordenacao.describe("Coordenação: conflito no Novo agendamento", () => {
  coordenacao(
    "UX52-T8-0x: profissional ocupado bloqueia e sugere o próximo horário livre",
    async ({ app: page }, info) => {
      // Pré-condição: E2E_CLINICA_SESSAO_HOJE é uma sessão de hoje do terapeuta
      // E2E_CLINICA_TERAPEUTA_NOME (ex.: "QA R4B Terapeuta"), às 8h.
      const alvo = process.env.E2E_CLINICA_SESSAO_HOJE;
      const profissional = process.env.E2E_CLINICA_TERAPEUTA_NOME;
      info.skip(
        !alvo || !profissional,
        "Defina E2E_CLINICA_SESSAO_HOJE e E2E_CLINICA_TERAPEUTA_NOME.",
      );
      info.skip(
        info.project.name === "mobile",
        "No celular o formulário é em passos; o conflito é o mesmo.",
      );
      const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(
        new Date(),
      );
      const dia = new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Sao_Paulo",
        weekday: "long",
      })
        .format(new Date())
        .split("-")[0];
      await page.goto("/clinica/agenda");
      await page.getByRole("button", { name: "Novo agendamento" }).first().click();
      const d = page.getByRole("dialog", { name: "Novo agendamento" });
      await d.getByRole("combobox", { name: /Criança/ }).click();
      await page
        .getByRole("listbox")
        .getByRole("option", { name: /Criança QA Bento/ })
        .click();
      await d.getByRole("combobox", { name: /Profissional/ }).click();
      await page
        .getByRole("listbox")
        .getByRole("option", { name: new RegExp(profissional!) })
        .click();
      await d.getByLabel("Sala").selectOption({ index: 1 });
      await d
        .getByLabel("Dia da semana")
        .selectOption({ label: dia.charAt(0).toUpperCase() + dia.slice(1) });
      await d.getByLabel("Horário").fill("08:00");
      await d.getByRole("radio", { name: "Só uma vez" }).click();
      await d.getByLabel("A partir de").fill(hoje);
      await d.getByRole("button", { name: "Marcar sessões" }).click();
      await expect(
        d.getByText(new RegExp(`${profissional} já tem sessão na ${dia}`, "i")),
      ).toBeVisible();
      await expect(d.getByRole("button", { name: /^Usar \d+h/ })).toBeVisible();
    },
  );
});
