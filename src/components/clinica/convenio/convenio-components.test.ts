// R4-D · Componentes do convênio renderizados no servidor (sem DOM):
// textos simples, nomes acessíveis e alvos de 44 px.
import { describe, it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { AuthorizationBalance, InsuranceAlert } from "@/types/clinic-financial";

vi.mock("@/lib/clinic-insurance.functions", () => ({
  getInsuranceAlertsServer: vi.fn(),
  renewAuthorizationServer: vi.fn(),
}));
vi.mock("@/lib/auth-headers", () => ({ authHeaders: async () => ({}) }));

const { SaldoAutorizacao, situationLabel } = await import("./SaldoAutorizacao");
const { AvisoCobertura, avisoCoberturaBloqueio, localDateTimeToIso } =
  await import("./AvisoCobertura");
const { renovacaoErros } = await import("./RenovarAutorizacaoDialog");
const { AlertasConvenioList } = await import("./AlertasConvenioBlock");

const davi: AuthorizationBalance = {
  authorizationId: "b5",
  patientId: "p",
  specialty: "fono",
  insurancePlan: "Saúde Alfa QA",
  validFrom: "2026-10-25",
  validUntil: "2026-12-07",
  status: "ativa",
  renewalOf: null,
  renewedBy: null,
  sessionsAuthorized: 8,
  sessionsDone: 8,
  sessionsRemaining: 0,
  sessionsOver: 0,
  sessionsScheduled: 2,
  sessionsScheduled14d: 2,
  remainingAfterScheduled: -2,
  daysToExpiry: 10,
  situation: "esgotada",
  legacyDivergent: false,
  passwordMasked: "****NA03",
  hasPassword: true,
  canRevealPassword: false,
};

describe("SaldoAutorizacao", () => {
  it("mostra saldo, validade e selo em texto, sem senha em claro", () => {
    const html = renderToStaticMarkup(
      createElement(SaldoAutorizacao, {
        balance: davi,
        today: "2026-11-27",
        onRenew: () => {},
        onHistory: () => {},
      }),
    );
    expect(html).toContain("0 de 8 restantes");
    expect(html).toContain("Válida até 07/12/2026");
    expect(html).toContain("Sessões esgotadas");
    expect(html).toContain("Há mais sessões marcadas do que o plano liberou.");
    expect(html).toContain("****NA03");
    expect(html).not.toContain("Mostrar");
    expect(html).toContain('aria-label="Renovar autorização de Fonoaudiologia"');
    expect(html).toContain("min-h-[44px]");
    expect(html).toContain('role="progressbar"');
    expect(html).not.toMatch(/R\$/);
  });
  it("linha do agendamento: 'Plano: 5 de 8 restantes'", () => {
    const html = renderToStaticMarkup(
      createElement(SaldoAutorizacao, {
        balance: { ...davi, sessionsDone: 3, sessionsRemaining: 5, remainingAfterScheduled: 3 },
        variant: "linha",
        today: "2026-11-01",
      }),
    );
    expect(html).toContain("Plano:</span> 5 de 8 restantes de Fonoaudiologia");
  });
  it("sem permissão de renovar, não mostra botões", () => {
    const html = renderToStaticMarkup(
      createElement(SaldoAutorizacao, { balance: davi, today: "2026-11-27" }),
    );
    expect(html).not.toContain("<button");
  });
  it("selos por data e saldo", () => {
    expect(situationLabel({ ...davi, sessionsRemaining: 3 }, "2026-11-27").label).toBe(
      "Vence em 10 dias",
    );
    expect(situationLabel(davi, "2026-12-08").label).toBe("Vencida");
    expect(situationLabel({ ...davi, sessionsRemaining: 3 }, "2026-11-01").label).toBe("Liberada");
  });
});

describe("AvisoCobertura", () => {
  const warning = {
    title: "A liberação do plano não cobre todas as sessões",
    text: "O plano liberou 8 sessões de Fonoaudiologia.",
    uncoveredDates: ["2026-12-09"],
    coveredCount: 2,
  };
  it("abre com 'aguardando liberação' marcado e mostra as saídas", () => {
    const html = renderToStaticMarkup(
      createElement(AvisoCobertura, { warning, onConfirm: () => {}, onCancel: () => {} }),
    );
    expect(html).toContain('role="alertdialog"');
    expect(html).toMatch(/checked="" value="pendente_autorizacao"/);
    expect(html).toContain("Marcar só as 2 cobertas");
    expect(html).toContain("Marcar como sem cobertura");
    expect(html).toContain("Marcar como particular");
    expect(html).toContain("Voltar");
    expect(html).toContain("Data: 09/12/2026");
  });
  it("'Usar outra autorização' só aparece quando há opção", () => {
    const without = renderToStaticMarkup(
      createElement(AvisoCobertura, { warning, onConfirm: () => {}, onCancel: () => {} }),
    );
    expect(without).not.toContain("Usar outra autorização");
    const withOpt = renderToStaticMarkup(
      createElement(AvisoCobertura, {
        warning,
        onConfirm: () => {},
        onCancel: () => {},
        options: [
          {
            authorizationId: "x",
            specialty: "fono",
            validFrom: "2026-12-01",
            validUntil: "2027-02-01",
            sessionsRemaining: 12,
            sessionsAuthorized: 12,
            remainingAfterScheduled: 12,
          },
        ],
      }),
    );
    expect(withOpt).toContain("Usar outra autorização");
  });
  it("não deixa continuar sem motivo, sem escolha ou sem o aceite do particular", () => {
    expect(avisoCoberturaBloqueio("pendente_autorizacao", {})).toBeNull();
    expect(avisoCoberturaBloqueio("sem_cobertura", { reason: " " })).toBe(
      "Escreva o motivo para continuar.",
    );
    expect(avisoCoberturaBloqueio("outra_autorizacao", {})).toBe("Escolha a autorização.");
    const guardians = [{ id: "g-fin" }];
    const ok = {
      agreed: true,
      guardians,
      guardianId: "g-fin",
      agreedAt: "2026-11-26T10:00:00-03:00",
      channel: "telefone",
      reason: "Plano não cobre",
      now: new Date("2026-11-27T12:00:00-03:00"),
    };
    expect(avisoCoberturaBloqueio("particular", { ...ok, guardians: [] })).toContain(
      "Cadastre o responsável financeiro",
    );
    expect(avisoCoberturaBloqueio("particular", { ...ok, agreed: false })).toBe(
      "Confirme que o responsável financeiro concordou em pagar.",
    );
    expect(avisoCoberturaBloqueio("particular", { ...ok, guardianId: "outro" })).toBe(
      "Escolha o responsável financeiro que concordou.",
    );
    expect(
      avisoCoberturaBloqueio("particular", { ...ok, agreedAt: "2026-11-28T10:00:00-03:00" }),
    ).toBe("A data do aceite não pode estar no futuro.");
    expect(avisoCoberturaBloqueio("particular", { ...ok, channel: "" })).toBe(
      "Informe como o responsável concordou.",
    );
    expect(avisoCoberturaBloqueio("particular", { ...ok, reason: "" })).toBe(
      "Escreva o motivo do particular.",
    );
    expect(avisoCoberturaBloqueio("particular", ok)).toBeNull();
    expect(localDateTimeToIso("2026-11-26T10:00")).toBe("2026-11-26T10:00:00-03:00");
    expect(localDateTimeToIso("26/11")).toBe("");
  });
});

describe("AlertasConvenioList", () => {
  const alert: InsuranceAlert = {
    key: "vence:b5",
    kind: "vence_15",
    storedId: "s",
    authorizationId: "b5",
    sessionId: null,
    patientId: "p",
    patientName: "Davi Q.",
    specialty: "fono",
    title: "Davi Q.: autorização de Fonoaudiologia vence em 10 dias",
    detail: "Válida até 07/12/2026. 0 de 8 restantes.",
    action: "renovar",
    actionLabel: "Renovar",
    severity: "atencao",
    dueDate: "2026-12-07",
  };
  it("lista com nome acessível e botão de 44 px", () => {
    const html = renderToStaticMarkup(
      createElement(AlertasConvenioList, { alerts: [alert], onAction: () => {} }),
    );
    expect(html).toContain('aria-label="Alertas do plano de saúde"');
    expect(html).toContain(
      'aria-label="Renovar: Davi Q.: autorização de Fonoaudiologia vence em 10 dias"',
    );
    expect(html).toContain("min-h-[44px]");
  });
  it("lista vazia explica em texto simples", () => {
    expect(renderToStaticMarkup(createElement(AlertasConvenioList, { alerts: [] }))).toContain(
      "Nenhum alerta do plano hoje.",
    );
  });
});

describe("D2 · senha no cartão (§3.2)", () => {
  it("coordenação: mascarada com botão Mostrar de 44 px", () => {
    const html = renderToStaticMarkup(
      createElement(SaldoAutorizacao, {
        balance: { ...davi, canRevealPassword: true },
        today: "2026-11-27",
        onRevealPassword: async () => "QASENHA03",
      }),
    );
    expect(html).toContain("****NA03");
    expect(html).toContain("Mostrar");
    expect(html).toContain('aria-label="Mostrar a senha inteira por 30 segundos"');
    expect(html).not.toContain("QASENHA03");
  });
  it("terapeuta e família: só 'senha cadastrada: sim'", () => {
    const html = renderToStaticMarkup(
      createElement(SaldoAutorizacao, {
        balance: { ...davi, passwordMasked: null },
        today: "2026-11-27",
      }),
    );
    expect(html).toContain("Senha cadastrada: sim");
    expect(html).not.toContain("****");
    expect(html).not.toContain("Mostrar");
  });
});

describe("D2 · aviso do particular", () => {
  it("sem responsável financeiro cadastrado, não há campo livre", () => {
    expect(avisoCoberturaBloqueio("particular", { agreed: true, guardians: [] })).toContain(
      "Cadastre o responsável financeiro",
    );
  });
});

describe("D2 · formulário de renovação", () => {
  const f = {
    authorizationNumber: "AU-QA-2",
    password: "QASENHA04",
    sessionsAuthorized: "40",
    validFrom: "2027-01-01",
    validUntil: "2027-03-31",
  };
  it("completo: sem erros", () => {
    expect(renovacaoErros(f)).toEqual([]);
  });
  it("exige senha, quantidade, início e validade", () => {
    expect(renovacaoErros({ ...f, password: " " })).toContain("Informe a senha da guia.");
    expect(renovacaoErros({ ...f, sessionsAuthorized: "0" })).toContain(
      "A quantidade de sessões precisa ser maior que zero.",
    );
    expect(renovacaoErros({ ...f, validFrom: "" })).toContain("Informe a data de início.");
    expect(renovacaoErros({ ...f, validUntil: "2026-12-01" })).toContain(
      "A validade não pode ser antes da data de início.",
    );
  });
});
