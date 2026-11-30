import { test as base, expect, type Page } from "@playwright/test";
import { E2E } from "../support/env";
import { LoginPage } from "../support/pages/auth";

/**
 * Fixture da parte B (telas da clínica, fatia 1): uma conta por papel.
 *
 * Variáveis (contas fictícias "QA" de um Supabase de TESTES):
 *   E2E_BASE_URL, E2E_ALLOW_WRITE=true,
 *   E2E_CLINICA_RECEPCAO_EMAIL / _PASSWORD,
 *   E2E_CLINICA_TERAPEUTA_EMAIL / _PASSWORD,
 *   E2E_CLINICA_COORDENACAO_EMAIL / _PASSWORD.
 * Opcional para o teste de presença: E2E_CLINICA_SESSAO_HOJE="Criança QA Ana|8h"
 * (uma sessão agendada hoje, do terapeuta acima, na mesma clínica).
 */
export type Papel = "recepcao" | "terapeuta" | "coordenacao";

const BLOQUEADOS = ["teamotech.online", "www.teamotech.online", "teamo-care-hub-dev.vercel.app"];

export function conta(papel: Papel) {
  const P = papel.toUpperCase();
  return {
    email: process.env[`E2E_CLINICA_${P}_EMAIL`] ?? "",
    password: process.env[`E2E_CLINICA_${P}_PASSWORD`] ?? "",
  };
}

export function motivoParaPular(papel: Papel): string | null {
  const c = conta(papel);
  if (!E2E.baseURL) return "Defina E2E_BASE_URL apontando para um ambiente com Supabase de TESTES.";
  if (BLOQUEADOS.includes(new URL(E2E.baseURL).hostname)) return "Host usa o Supabase de produção.";
  if (!E2E.allowWrite) return "Defina E2E_ALLOW_WRITE=true (os testes marcam presença e desfazem).";
  if (!c.email || !c.password)
    return `Defina E2E_CLINICA_${papel.toUpperCase()}_EMAIL e _PASSWORD.`;
  return null;
}

export async function entrarComo(page: Page, papel: Papel) {
  const c = conta(papel);
  await new LoginPage(page).login(c.email, c.password);
}

/** Página já logada no papel pedido. Pula o teste, com o motivo, se faltar configuração. */
export function testeDoPapel(papel: Papel) {
  return base.extend<{ app: Page }>({
    app: async ({ page }, use, testInfo) => {
      const motivo = motivoParaPular(papel);
      testInfo.skip(motivo !== null, motivo ?? "");
      await entrarComo(page, papel);
      await use(page);
    },
  });
}

export async function semRolagemHorizontal(page: Page) {
  // INT-2: com emulação de celular, conteúdo largo alarga a própria janela
  // (innerWidth passa de 390); compara com o viewport pedido, não com innerWidth.
  const pedido = page.viewportSize()?.width ?? 0;
  const medido = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    janela: window.innerWidth,
  }));
  const largura = pedido || medido.janela;
  const scroll = Math.max(medido.scroll, medido.janela);
  expect(scroll, `rolagem horizontal: ${scroll}px de conteúdo em ${largura}px`).toBeLessThanOrEqual(
    largura + 1,
  );
}

export { expect };
