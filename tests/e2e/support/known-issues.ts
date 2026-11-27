/**
 * Problemas conhecidos do relatório de QA de 26/11/2026 (doc 03 do Startup Brain).
 *
 * Os testes que cobrem um problema ainda aberto usam test.fail() e carregam a anotação
 * "known-issue". Quando a Engenharia corrigir, o teste passa e o Playwright reprova com
 * "expected to fail, but passed": é o sinal para REMOVER o test.fail() e virar regressão.
 */
import type { TestInfo } from "@playwright/test";

export const ISSUES = {
  P1: "P1 - confirmação de e-mail sem tela de código / login sem explicação",
  P2: "P2 - 'Consulta' não salva (front antigo envia 'medica')",
  P3: "P3 - datas em UTC (diário, documentos, agenda): à noite grava o dia seguinte",
  P5: "P5 - rotas 404 e link de Termos '#'",
  P6: "P6 - alvos de toque menores que 44x44",
  P7: "P7 - botões só de ícone sem nome acessível",
  P8: "P8 - profissional exige e-mail",
  P9: "P9 - linguagem clínica e gênero presumido",
  P10: "P10 - navegação incompleta (sem landing em '/', menu sem Perfil, inputs da agenda sem label)",
  A11Y_CONTRASTE_CADASTRO:
    "Acessibilidade - contraste insuficiente em /cadastro (7 nós, relatório 26/11)",
} as const;

export type IssueId = keyof typeof ISSUES;

/** Anota o teste como ligado a um problema conhecido (aparece no relatório HTML). */
export function annotateIssue(testInfo: TestInfo, id: IssueId, extra?: string) {
  testInfo.annotations.push({
    type: "known-issue",
    description: extra ? `${ISSUES[id]} | ${extra}` : ISSUES[id],
  });
}
