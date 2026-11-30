import { describe, expect, it } from "vitest";
import { barraInferior, menuDoPapel, pode, podeAbrir } from "./papeis";
import {
  avisoAntesDoVeio,
  decisaoDaEscolha,
  entradaDaMarca,
  entradaDoDesfazer,
  ERRO_PRESENCA,
  MOTIVO_DESFAZER,
  MOTIVOS_FALTA_AVISADA,
  motivoDaMarca,
  mostraBotoesDePresenca,
  statusDaMarca,
  textoDoErroDePresenca,
  agoraEmSaoPaulo,
  sessaoJaComecou,
} from "./presenca";
import { contarHoje, dataPorExtenso, resumoDoDia, saudacao } from "./hoje";
import { attendanceInput } from "@/types/fatia1";
import type { AuthorizationBalance } from "@/types/clinic-financial";

describe("menu por papel (doc 52, 3.3; doc 65)", () => {
  it("recepção: Hoje, Agenda, Pacientes e Convênios (consulta); sem Equipe, Avaliações e Grupos", () => {
    const ids = menuDoPapel("receptionist").map((i) => i.id);
    expect(ids).toEqual(["hoje", "agenda", "pacientes", "convenios"]);
    expect(pode.consultarConvenios("receptionist")).toBe(true);
    expect(podeAbrir("receptionist", "/clinica/equipe")).toBe(false);
    expect(podeAbrir("receptionist", "/clinica/grupos")).toBe(false);
    expect(podeAbrir("receptionist", "/clinica/pacientes/novo")).toBe(true);
  });
  it("terapeuta não vê Equipe nem agenda toda, e não agenda", () => {
    expect(menuDoPapel("therapist").map((i) => i.id)).not.toContain("equipe");
    expect(pode.agendar("therapist")).toBe(false);
    expect(pode.verAgendaToda("therapist")).toBe(false);
  });
  it("AT é papel próprio: só a própria agenda e presença nas próprias sessões", () => {
    expect(pode.marcarPresenca("at", true)).toBe(true);
    expect(pode.marcarPresenca("at", false)).toBe(false);
    expect(pode.agendar("at")).toBe(false);
  });
  it("recepção convida a família; só a coordenação desfaz a conexão", () => {
    expect(pode.convidarFamilia("receptionist")).toBe(true); // decisão do Atlas (INT-1)
    expect(pode.convidarFamilia("therapist")).toBe(false);
    expect(pode.arquivarPaciente("receptionist")).toBe(false);
    expect(pode.arquivarPaciente("coordinator")).toBe(true);
    expect(pode.desfazerConexao("receptionist")).toBe(false);
    expect(pode.desfazerConexao("coordinator")).toBe(true);
  });
  it("barra inferior: no máximo 3 fixos + Mais", () => {
    const { fixos, mais } = barraInferior("coordinator");
    expect(fixos.map((i) => i.rotulo)).toEqual(["Hoje", "Agenda", "Pacientes"]);
    expect(mais.map((i) => i.rotulo)).toContain("Equipe");
    expect(menuDoPapel("coordinator").some((i) => i.rotulo === "Grupos")).toBe(false);
  });
});

describe("presença (T9; doc 65 itens 1 e 2)", () => {
  it("sessão futura não mostra Veio/Faltou", () => {
    expect(
      mostraBotoesDePresenca({ session_date: "2026-11-28", status: "agendada" }, "2026-11-27"),
    ).toBe(false);
    expect(
      mostraBotoesDePresenca({ session_date: "2026-11-27", status: "agendada" }, "2026-11-27"),
    ).toBe(true);
    expect(
      mostraBotoesDePresenca({ session_date: "2026-11-20", status: "realizada" }, "2026-11-27"),
    ).toBe(false);
  });
  it("falta sempre leva motivo (constraint clinic_sessions_absence_reason_required)", () => {
    expect(motivoDaMarca("faltou_sem_aviso")).toEqual({
      absenceReason: "sem_aviso",
      notifiedBy: null,
    });
    expect(motivoDaMarca("faltou_avisou", "doenca")).toEqual({
      absenceReason: "doenca",
      notifiedBy: "familia",
    });
    expect(motivoDaMarca("veio")).toBeNull();
    expect(statusDaMarca("faltou_avisou")).toBe("falta_justificada");
  });
  it("contagens do Hoje", () => {
    const s = (d: string, h: string, extra = {}) => ({
      session_date: d,
      start_time: h,
      status: "agendada",
      ...extra,
    });
    const c = contarHoje(
      [
        s("2026-11-27", "08:00"),
        s("2026-11-27", "15:00", { family_confirmation: "confirmada" }),
        s("2026-11-25", "09:00"),
        s("2026-11-30", "09:00", { coverage_status: "pendente_autorizacao" }),
      ],
      "2026-11-27",
      "10:00",
    );
    expect(c).toEqual({ semConfirmacao: 1, presencaAMarcar: 2, aguardandoPlano: 1 });
  });
});

const CLINIC = "a0000000-0000-4000-b000-000000000001";
const SESSION = "c0000000-0000-4000-b000-000000000001";

describe("presença com markAttendanceServer (attendanceInput da parte A)", () => {
  it("Veio, Faltou sem aviso e Faltou com motivo passam no contrato", () => {
    expect(attendanceInput.safeParse(entradaDaMarca(CLINIC, SESSION, "veio")).success).toBe(true);
    const semAviso = entradaDaMarca(CLINIC, SESSION, "faltou_sem_aviso");
    expect(semAviso).toMatchObject({ status: "falta_nao_justificada", absenceReason: "sem_aviso" });
    expect(attendanceInput.safeParse(semAviso).success).toBe(true);
    const avisou = entradaDaMarca(CLINIC, SESSION, "faltou_avisou", "transporte");
    expect(avisou).toMatchObject({
      status: "falta_justificada",
      absenceReason: "transporte",
      notifiedBy: "familia",
    });
    expect(attendanceInput.safeParse(avisou).success).toBe(true);
  });
  it("Desfazer volta para agendada com o motivo que o servidor exige", () => {
    const d = entradaDoDesfazer(CLINIC, SESSION);
    expect(d).toEqual({
      clinicId: CLINIC,
      sessionId: SESSION,
      status: "agendada",
      changeReason: MOTIVO_DESFAZER,
    });
    expect(MOTIVO_DESFAZER).toBe("Desfeito pelo botão Desfazer");
    expect(attendanceInput.safeParse(d).success).toBe(true);
  });
  it("motivos da falta avisada usam os rótulos do contrato e não incluem os da clínica", () => {
    const codigos = MOTIVOS_FALTA_AVISADA.map((m) => m.codigo as string);
    expect(codigos).not.toContain("sem_aviso");
    expect(codigos).not.toContain("feriado");
    expect(MOTIVOS_FALTA_AVISADA.find((m) => m.codigo === "doenca")?.rotulo).toBe("Doença");
  });
  it("erro nunca cru: usa a mensagem do Result ou o texto padrão", () => {
    expect(textoDoErroDePresenca(null)).toBe(ERRO_PRESENCA);
    expect(textoDoErroDePresenca({ error: "erro_interno", message: "x" })).toBe(ERRO_PRESENCA);
    expect(
      textoDoErroDePresenca({ error: "dados_invalidos", message: "Ainda não chegou o dia." }),
    ).toBe("Ainda não chegou o dia.");
  });
});

describe("9ª sessão de 8 (doc 46 §5.3 caso 4)", () => {
  const saldo = (restantes: number): AuthorizationBalance => ({
    authorizationId: "aut-1",
    patientId: "p1",
    specialty: "fono",
    insurancePlan: "Plano QA",
    validFrom: "2026-09-01",
    validUntil: "2026-12-06",
    status: "ativa",
    renewalOf: null,
    renewedBy: null,
    sessionsAuthorized: 8,
    sessionsDone: 8 - restantes,
    sessionsRemaining: restantes,
    sessionsOver: 0,
    sessionsScheduled: 1,
    sessionsScheduled14d: 1,
    remainingAfterScheduled: restantes - 1,
    daysToExpiry: 9,
    situation: "normal",
    legacyDivergent: false,
    passwordMasked: null,
    hasPassword: false,
    canRevealPassword: false,
  });
  const s = {
    session_date: "2026-11-27",
    status: "agendada",
    specialty: "fono",
    coverage_status: "coberta",
    insurance_authorization_id: "aut-1",
  };
  it("saldo zerado pede confirmação; com saldo, não", () => {
    const a = avisoAntesDoVeio(s, [saldo(0)]);
    expect(a?.title).toBe("Esta sessão passa do que o plano liberou");
    expect(a?.text).toContain("O plano liberou 8 sessões de Fonoaudiologia");
    expect(avisoAntesDoVeio(s, [saldo(3)])).toBeNull();
  });
  it("sem_cobertura pede confirmação; particular nunca", () => {
    expect(avisoAntesDoVeio({ ...s, coverage_status: "sem_cobertura" }, null)).not.toBeNull();
    expect(avisoAntesDoVeio({ ...s, coverage_status: "particular" }, [saldo(0)])).toBeNull();
  });
  it("escolha do aviso vira chamada de D", () => {
    expect(decisaoDaEscolha({ choice: "sem_cobertura", reason: "Renovação pedida" })).toEqual({
      tipo: "decidir",
      choice: "sem_cobertura",
      reason: "Renovação pedida",
    });
    expect(
      decisaoDaEscolha({
        choice: "particular",
        guardianId: "g-1",
        agreedAt: "2026-11-27T09:00:00-03:00",
        channel: "telefone",
        reason: "Família pediu particular",
      }),
    ).toEqual({
      tipo: "decidir",
      choice: "particular",
      guardianId: "g-1",
      agreedAt: "2026-11-27T09:00:00-03:00",
      channel: "telefone",
      reason: "Família pediu particular",
    });
    expect(decisaoDaEscolha({ choice: "outra_autorizacao", authorizationId: "aut-2" })).toEqual({
      tipo: "ligar",
      authorizationId: "aut-2",
    });
  });
});

describe("Hoje: saudação, data e resumo (REVISAO-DESIGN itens 5 e 6)", () => {
  it("saudação usa o nome do perfil; sem nome, só 'Bom dia.'", () => {
    expect(saudacao("Coordenação QA", "08:30")).toBe("Bom dia, Coordenação QA.");
    expect(saudacao("", "08:30")).toBe("Bom dia.");
    expect(saudacao(null, "14:00")).toBe("Boa tarde.");
    expect(saudacao("qa@example.com", "20:00")).toBe("Boa noite.");
  });
  it("data por extenso só com a primeira letra maiúscula", () => {
    expect(dataPorExtenso("2026-11-27")).toBe("Sexta-feira, 27 de novembro de 2026");
  });
  it("contador com singular e plural certos", () => {
    const s = [
      { session_date: "2026-11-27", status: "realizada" },
      { session_date: "2026-11-26", status: "falta_justificada" },
    ];
    expect(resumoDoDia(s, "2026-11-27")).toBe("1 realizada · 0 faltas");
    expect(
      resumoDoDia(
        [...s, { session_date: "2026-11-27", status: "falta_nao_justificada" }],
        "2026-11-27",
      ),
    ).toBe("1 realizada · 1 falta");
  });
});

describe("N-02 (doc 66): botões antes do horário", () => {
  it("sessão das 8h às 02h50 de São Paulo ainda não começou; às 8h começa", () => {
    const s = { session_date: "2026-11-27", start_time: "08:00:00" };
    expect(sessaoJaComecou(s, new Date("2026-11-27T05:50:00Z"))).toBe(false);
    expect(sessaoJaComecou(s, new Date("2026-11-27T11:00:00Z"))).toBe(true);
    expect(sessaoJaComecou(s, new Date("2026-11-28T01:30:00Z"))).toBe(true);
  });
  it("relógio de São Paulo, não do aparelho", () => {
    expect(agoraEmSaoPaulo(new Date("2026-11-28T01:30:00Z"))).toBe("2026-11-27T22:30");
  });
});
