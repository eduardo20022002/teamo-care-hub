// Fatia 1, parte C: regras das telas da família e o gateway de protótipo.
import { describe, expect, it } from "vitest";
import {
  avaliarAvisoMinimo,
  CONSENTIMENTO_INICIAL,
  decisoesDoConsentimento,
  diaCurto,
  diaLocal,
  horaCurta,
  mascararEmail,
  podeAceitar,
  podeResponder,
  rotuloLocal,
  sessoesDoProximoDia,
  STATUS_FAMILIA,
  tituloSessao,
} from "../regras";
import { T } from "../textos";
import { criarGatewayPrototipo } from "../prototipo";
import type { FamilyClinicSession } from "../contrato";
import { FAMILY_REASON_TO_ABSENCE_CODE } from "../contrato";

function s(startsAt: string, extra: Partial<FamilyClinicSession> = {}): FamilyClinicSession {
  return {
    id: startsAt,
    linkId: "l1",
    clinicName: "Clínica QA",
    clinicPhone: null,
    childName: "Criança QA 1",
    specialty: "fono",
    professionalFirstName: "Bruno",
    location: "clinica",
    roomName: "Sala 2",
    startsAt,
    endsAt: startsAt,
    status: "agendada",
    familyConfirmation: "pendente",
    familyConfirmedAt: null,
    minNoticeHours: 24,
    replacementPlanned: false,
    ...extra,
  };
}

describe("consentimento do vínculo (T6)", () => {
  it("nenhuma opção vem marcada", () => {
    expect(CONSENTIMENTO_INICIAL.vinculoClinica).toBe(false);
    expect(CONSENTIMENTO_INICIAL.planoSaude).toBe(false);
    expect(podeAceitar(CONSENTIMENTO_INICIAL)).toBe(false);
  });

  it("só a caixa 1 libera o aceite", () => {
    expect(podeAceitar({ vinculoClinica: true, planoSaude: false })).toBe(true);
    expect(podeAceitar({ vinculoClinica: false, planoSaude: true })).toBe(false);
  });

  it("UX52-T6-01: aceitar só a caixa 1 registra uma finalidade e nenhuma opcional", () => {
    expect(decisoesDoConsentimento({ vinculoClinica: true, planoSaude: false })).toEqual([
      { purpose: "vinculo_clinica", granted: true },
    ]);
  });

  it("fatia 1 ignora a finalidade do plano de saúde mesmo se marcada (A15)", () => {
    expect(decisoesDoConsentimento({ vinculoClinica: true, planoSaude: true }, 1)).toHaveLength(1);
    expect(decisoesDoConsentimento({ vinculoClinica: true, planoSaude: true }, 2)).toHaveLength(2);
  });
});

describe("datas no fuso de São Paulo", () => {
  it("sessão às 23h30 de SP fica no dia certo (não no dia seguinte em UTC)", () => {
    const iso = "2026-12-05T02:30:00.000Z"; // 04/12 23h30 em SP
    expect(diaLocal(iso)).toBe("2026-12-04");
    expect(horaCurta(iso)).toBe("23h30");
    expect(diaCurto(iso)).toBe("sexta, 04/12");
  });

  it("hora cheia sem minutos", () => {
    expect(horaCurta("2026-12-04T12:00:00.000Z")).toBe("9h");
  });
});

describe("aviso mínimo (T11, UX52-T11-01)", () => {
  const agora = new Date("2026-12-04T09:00:00.000Z");
  it("sessão em 3 h com regra de 24 h: em cima da hora", () => {
    const r = avaliarAvisoMinimo(s("2026-12-04T12:00:00.000Z"), agora);
    expect(r.emCimaDaHora).toBe(true);
    expect(r.horasDeAntecedencia).toBe(3);
  });
  it("sessão em 2 dias: dentro do prazo", () => {
    expect(avaliarAvisoMinimo(s("2026-12-06T12:00:00.000Z"), agora).emCimaDaHora).toBe(false);
  });
  it("clínica sem regra (0 h): nunca em cima da hora", () => {
    expect(
      avaliarAvisoMinimo(s("2026-12-04T09:30:00.000Z", { minNoticeHours: 0 }), agora).emCimaDaHora,
    ).toBe(false);
  });
  it("o texto mostra a regra da clínica antes de enviar", () => {
    expect(T.regraAviso("Clínica QA", 24)).toBe(
      "A Clínica QA pede aviso com 24 horas. Avisando agora, a falta pode contar como sem aviso. Quer avisar mesmo assim?",
    );
  });
});

describe("confirmação (T10, T11)", () => {
  const agora = new Date("2026-12-04T09:00:00.000Z");
  it("pode responder até o horário; depois, os botões somem", () => {
    expect(podeResponder(s("2026-12-04T09:01:00.000Z"), agora)).toBe(true);
    expect(podeResponder(s("2026-12-04T09:00:00.000Z"), agora)).toBe(false);
  });
  it("sessão cancelada pela clínica não tem botões", () => {
    expect(
      podeResponder(s("2026-12-05T09:00:00.000Z", { status: "cancelada_clinica" }), agora),
    ).toBe(false);
  });
  it("agrupa as sessões do próximo dia (Confirmar as 3)", () => {
    const lista = [
      s("2026-12-06T12:00:00.000Z"),
      s("2026-12-06T13:00:00.000Z"),
      s("2026-12-06T17:00:00.000Z"),
      s("2026-12-08T12:00:00.000Z"),
    ];
    expect(sessoesDoProximoDia(lista, agora)).toHaveLength(3);
  });
});

describe("linguagem para a família", () => {
  it("glossário do doc 52 §2.5", () => {
    expect(STATUS_FAMILIA.realizada).toBe("Aconteceu");
    expect(STATUS_FAMILIA.falta_nao_justificada).toBe("Faltou sem aviso");
    expect(STATUS_FAMILIA.cancelada_clinica).toBe("A clínica cancelou");
  });
  it("local pelo nome e título curto", () => {
    expect(rotuloLocal("domicilio", null)).toBe("Em casa");
    expect(rotuloLocal("clinica", "Sala 2")).toBe("Sala 2");
    expect(tituloSessao({ specialty: "fono", professionalFirstName: "Bruno" })).toBe(
      "Fono com Bruno",
    );
  });
  it("nenhum texto da família usa termos proibidos", () => {
    const proibidos =
      /\b(glosa|guia|senha|TUSS|CID|PTI|OTP|paciente|Visualizador|Administrador)\b/i;
    const todos: string[] = [];
    for (const v of Object.values(T)) {
      if (typeof v === "string") todos.push(v);
      else if (typeof v === "function")
        todos.push(String((v as (...a: unknown[]) => string)("X", "Y", 24)));
      else if (Array.isArray(v)) todos.push(...v);
      else if (v && typeof v === "object")
        todos.push(...Object.values(v as Record<string, string>));
    }
    // O diálogo da clínica (T12) fala com a clínica e pode dizer "paciente".
    const daFamilia = todos.filter((t) => !t.startsWith("A família deixa de ver"));
    for (const t of daFamilia) expect(t, t).not.toMatch(proibidos);
  });
  it("e-mail mascarado", () => {
    expect(mascararEmail("ana.qa@exemplo.com")).toBe("a***@exemplo.com");
  });
  it("motivos da família viram códigos do banco (R3-51)", () => {
    expect(FAMILY_REASON_TO_ABSENCE_CODE.crianca_doente).toBe("doenca");
  });
});

describe("gateway de protótipo", () => {
  it("recusa aceite sem a caixa 1 e não registra nada", async () => {
    const gw = criarGatewayPrototipo({ conectado: false });
    const r = await gw.acceptInvite({
      inviteToken: "t",
      child: { kind: "existente", childId: "child-qa-1" },
      decisions: [],
      termKind: "vinculo_clinica",
      termVersion: "v",
      guardianDeclaration: true,
    });
    expect(r).toEqual({ ok: false, code: "CONSENT_REQUIRED" });
    expect(gw.consentLedger()).toHaveLength(0);
  });

  it("aceite com a caixa 1 cria o vínculo e 1 linha no livro", async () => {
    const gw = criarGatewayPrototipo({ conectado: false });
    const r = await gw.acceptInvite({
      inviteToken: "t",
      child: { kind: "existente", childId: "child-qa-1" },
      decisions: [{ purpose: "vinculo_clinica", granted: true }],
      termKind: "vinculo_clinica",
      termVersion: "v1",
      guardianDeclaration: true,
    });
    expect(r.ok).toBe(true);
    expect(gw.consentLedger()).toEqual([
      expect.objectContaining({ purpose: "vinculo_clinica", granted: true }),
    ]);
    expect((await gw.listMyClinicLinks()).filter((l) => l.status === "ativo")).toHaveLength(1);
  });

  it("E6: criança já conectada não cria outro vínculo", async () => {
    const gw = criarGatewayPrototipo({ conectado: false, cenario: "ja_conectada" });
    const r = await gw.acceptInvite({
      inviteToken: "t",
      child: { kind: "existente", childId: "child-qa-1" },
      decisions: [{ purpose: "vinculo_clinica", granted: true }],
      termKind: "vinculo_clinica",
      termVersion: "v1",
      guardianDeclaration: true,
    });
    expect(r).toEqual({ ok: false, code: "ALREADY_LINKED" });
  });

  it("UX52-T12-01: desfazer pela família tira as sessões da leitura", async () => {
    const gw = criarGatewayPrototipo();
    const faixa = { from: "2000-01-01T00:00:00Z", to: "2100-01-01T00:00:00Z" };
    expect((await gw.listMyClinicSessions(faixa)).length).toBeGreaterThan(0);
    expect((await gw.revokeLinkAsFamily("link-qa-1")).ok).toBe(true);
    const restantes = await gw.listMyClinicSessions(faixa);
    expect(restantes.filter((x) => x.linkId === "link-qa-1")).toHaveLength(0);
    // A outra criança, com vínculo próprio, continua.
    expect(restantes.every((x) => x.linkId === "link-qa-2")).toBe(true);
  });

  it("falha de rede não confirma nada (UX-F3-06)", async () => {
    const gw = criarGatewayPrototipo();
    gw.setFalharEscrita(true);
    const r = await gw.confirmSessions({ sessionIds: ["s-d5"] });
    expect(r.ok).toBe(false);
    const faixa = { from: "2000-01-01T00:00:00Z", to: "2100-01-01T00:00:00Z" };
    const sessao = (await gw.listMyClinicSessions(faixa)).find((x) => x.id === "s-d5");
    expect(sessao?.familyConfirmation).toBe("pendente");
  });
});
