// Regras puras do Novo agendamento e da Agenda. Sem jsdom: o componente em si
// (Dialog/Drawer em portal) não renderiza no servidor, então testamos as peças
// que decidem o que aparece e o que é enviado.
import { describe, it, expect } from "vitest";
import {
  blocosDeCriacao,
  diasNoIntervalo,
  entradaDoBloco,
  errosDoPasso,
  filtrarPorNome,
  formularioInicial,
  opcoesParaEscolher,
  pedidoDoFormulario,
  planoDeCriacao,
  primeiroCampoComErro,
  temDataEHora,
  textoDeSucesso,
  textoDoConflito,
  textoDoErroAoSalvar,
  usaPlano,
  validarFormulario,
  ERRO_AO_SALVAR,
  type ItemDoPlano,
  type ResultadoDaData,
} from "./novoAgendamentoRegras";
import { scheduleInput } from "@/types/fatia1";
import {
  cabecalhoDoPainel,
  colunasDaAgenda,
  COLUNA_FORA_DA_CLINICA,
  faixaDeHorario,
  linhaDaSala,
  linhaDeStatus,
  filtrarSessoesDaAgenda,
  segundaDaSemana,
} from "./agendaVisao";
import { gerarDatas, resumoDoAgendamento } from "./agendamento";

const HOJE = "2026-11-27";

describe("validarFormulario", () => {
  it("formulário vazio: erros na ordem visual e foco na criança", () => {
    const e = validarFormulario(formularioInicial(HOJE), HOJE);
    expect(Object.keys(e)).toEqual([
      "patientId",
      "especialidade",
      "therapistId",
      "roomId",
      "diaDaSemana",
      "horario",
    ]);
    expect(e.patientId).toBe("Escolha a criança na lista.");
    expect(primeiroCampoComErro(e)).toBe("patientId");
  });

  it("endereço só é pedido em domicílio ou escola, e sala só na clínica", () => {
    const base = {
      ...formularioInicial(HOJE),
      patientId: "p",
      especialidade: "fono" as const,
      therapistId: "t",
      diaDaSemana: "5",
      horario: "09:00",
    };
    expect(validarFormulario({ ...base, local: "domicilio" }, HOJE)).toEqual({
      endereco: "Escreva o endereço.",
    });
    expect(validarFormulario({ ...base, local: "online" }, HOJE)).toEqual({});
    expect(validarFormulario({ ...base, local: "clinica" }, HOJE)).toEqual({
      roomId: "Escolha a sala.",
    });
  });

  it("data no passado e semanas fora de 1 a 12 (contrato da parte A)", () => {
    const f = {
      ...formularioInicial(HOJE),
      patientId: "p",
      especialidade: "fono" as const,
      therapistId: "t",
      roomId: "r",
      diaDaSemana: "5",
      horario: "09:00",
    };
    expect(validarFormulario({ ...f, aPartirDe: "2026-11-26" }, HOJE).aPartirDe).toBe(
      "Escolha uma data de hoje em diante.",
    );
    expect(validarFormulario({ ...f, semanas: 13 }, HOJE).semanas).toBe(
      "Escolha de 1 a 12 semanas.",
    );
    expect(validarFormulario({ ...f, semanas: 12 }, HOJE)).toEqual({});
    expect(validarFormulario({ ...f, semanas: Number.NaN }, HOJE).semanas).toBeDefined();
    expect(validarFormulario({ ...f, repetir: "uma", semanas: 0 }, HOJE)).toEqual({});
  });

  it("erros por passo do celular", () => {
    const e = validarFormulario(formularioInicial(HOJE), HOJE);
    expect(Object.keys(errosDoPasso(e, 1))).toEqual(["patientId", "especialidade", "therapistId"]);
    expect(Object.keys(errosDoPasso(e, 2))).toEqual(["roomId", "diaDaSemana", "horario"]);
    expect(errosDoPasso(e, 3)).toEqual({});
  });
});

describe("formulário -> pedido -> resumo", () => {
  it("monta o resumo do doc 52", () => {
    const f = {
      ...formularioInicial(HOJE),
      patientId: "p",
      therapistId: "t",
      roomId: "r2",
      diaDaSemana: "5",
      horario: "09:00",
      aPartirDe: "2026-12-04",
    };
    expect(temDataEHora(f)).toBe(true);
    const p = pedidoDoFormulario(f, {
      crianca: "Criança QA 1",
      profissional: "Bruno",
      sala: "Sala 2",
    });
    expect(resumoDoAgendamento(p, gerarDatas(p))).toBe(
      "Vamos marcar 8 sessões: sextas, 9h às 9h50, de 04/12 a 22/01, com Bruno, na Sala 2.",
    );
  });

  it("'Só uma vez' vira 1 semana e fora da clínica não leva sala", () => {
    const f = {
      ...formularioInicial(HOJE),
      repetir: "uma" as const,
      local: "escola" as const,
      roomId: "r2",
      diaDaSemana: "1",
      horario: "10:00",
    };
    const p = pedidoDoFormulario(f, { crianca: "A", profissional: "B", sala: "Sala 2" });
    expect(p.semanas).toBe(1);
    expect(p.roomId).toBeNull();
    expect(p.roomName).toBeNull();
  });

  it("sem dia ou horário não há datas", () => {
    expect(temDataEHora(formularioInicial(HOJE))).toBe(false);
  });
});

describe("filtrarPorNome", () => {
  const lista = [{ n: "João Lúcio" }, { n: "Ana Clara" }, { n: "MARIA ÂNGELA" }];
  it("busca sem acento e sem diferença de maiúscula", () => {
    expect(filtrarPorNome(lista, "joao", (i) => i.n).map((i) => i.n)).toEqual(["João Lúcio"]);
    expect(filtrarPorNome(lista, "angela", (i) => i.n).map((i) => i.n)).toEqual(["MARIA ÂNGELA"]);
    expect(filtrarPorNome(lista, "  ", (i) => i.n)).toHaveLength(3);
  });
});

const CLINIC = "a0000000-0000-4000-b000-000000000001";
const PAC = "b2000000-0000-4000-b000-000000000001";
const PROF = "11111111-1111-4111-8111-111111111111";
const SALA = "b1000000-0000-4000-b000-000000000001";
const AUT = "d0000000-0000-4000-b000-000000000001";
const AUT2 = "d0000000-0000-4000-b000-000000000002";
const RESP = "e0000000-0000-4000-b000-000000000001";
const auto = { status: "auto" } as const;
const item = (data: string, cobertura: ItemDoPlano["cobertura"] = auto): ItemDoPlano => ({
  data,
  cobertura,
  depois: null,
});

describe("criação com scheduleSessionsServer (parte A)", () => {
  it("datas seguidas com a mesma cobertura viram um bloco; pulo de semana abre outro", () => {
    const sem = { status: "sem_cobertura" as const, reason: "Renovação pedida" };
    const blocos = blocosDeCriacao([
      item("2026-12-04"),
      item("2026-12-25"),
      item("2027-01-01"),
      item("2027-01-15", sem),
      item("2026-12-11"),
      item("2027-01-22", sem),
      item("2027-01-08", {
        status: "particular",
        agreedGuardianId: RESP,
        channel: "telefone",
        reason: "Família prefere particular",
      }),
    ]);
    expect(blocos.map((b) => [b.inicio, b.fim, b.cobertura.status, b.datas.length])).toEqual([
      ["2026-12-04", "2026-12-11", "auto", 2],
      ["2026-12-25", "2027-01-01", "auto", 2],
      ["2027-01-08", "2027-01-08", "particular", 1],
      ["2027-01-15", "2027-01-22", "sem_cobertura", 2],
    ]);
  });

  it("entrada do bloco passa no scheduleInput: weekdays 1=seg..7=dom e weeks = datas do bloco", () => {
    const f = {
      ...formularioInicial(HOJE),
      patientId: PAC,
      especialidade: "fono" as const,
      therapistId: PROF,
      roomId: SALA,
      diaDaSemana: "5",
      horario: "09:00",
    };
    const [b] = blocosDeCriacao([item("2026-12-04"), item("2026-12-11"), item("2026-12-18")]);
    const e = entradaDoBloco(CLINIC, f, b);
    expect(e).toMatchObject({ startsOn: "2026-12-04", weekdays: [5], weeks: 3, roomId: SALA });
    expect(scheduleInput.safeParse(e).success).toBe(true);
    // Domingo vira 7; sessão avulsa vai sem weekdays.
    const [dom] = blocosDeCriacao([item("2026-12-06")]);
    expect(entradaDoBloco(CLINIC, f, dom).weekdays).toEqual([7]);
    expect(entradaDoBloco(CLINIC, { ...f, repetir: "uma" }, dom)).toMatchObject({
      weekdays: [],
      weeks: 1,
    });
  });

  it("fora da clínica vai sem sala e com o endereço em locationNote", () => {
    const f = {
      ...formularioInicial(HOJE),
      patientId: PAC,
      especialidade: "aba" as const,
      therapistId: PROF,
      roomId: SALA,
      local: "domicilio" as const,
      endereco: "Rua das Flores, 10",
      diaDaSemana: "1",
      horario: "10:00",
    };
    const [b] = blocosDeCriacao([item("2026-11-30")]);
    const e = entradaDoBloco(CLINIC, f, b);
    expect(e.roomId).toBeNull();
    expect(e.locationNote).toBe("Rua das Flores, 10");
    expect(scheduleInput.safeParse(e).success).toBe(true);
  });

  it("textos de sucesso, de erro e de conflito (nunca cru)", () => {
    expect(textoDeSucesso(8)).toBe("8 sessões marcadas.");
    expect(textoDeSucesso(1)).toBe("1 sessão marcada.");
    expect(textoDoErroAoSalvar("duplicate key value")).toBe(ERRO_AO_SALVAR);
    expect(textoDoErroAoSalvar({ error: "erro_interno", message: "x" })).toBe(ERRO_AO_SALVAR);
    expect(textoDoErroAoSalvar({ error: "dados_invalidos", message: "Escolha a sala." })).toBe(
      "Escolha a sala.",
    );
    expect(
      textoDoConflito({
        kind: "terapeuta",
        date: "2026-12-04",
        startTime: "09:00",
        suggestion: { date: "2026-12-04", startTime: "10:00" },
      }),
    ).toBe("O profissional já tem sessão na sexta, 04/12, às 9h. Próximo horário livre: 10h.");
    expect(
      textoDoConflito({ kind: "sala", date: "2026-12-04", startTime: "09:00", suggestion: null }),
    ).toContain("Não há horário livre");
  });
});

describe("cobertura pela parte D (suggestSessionCoverageServer)", () => {
  const DATAS = ["2026-12-04", "2026-12-11", "2026-12-18"];
  const results: ResultadoDaData[] = [
    {
      date: "2026-12-04",
      pick: { kind: "coberta", authorizationId: AUT, remainingBefore: 2, authorized: 8 },
    },
    {
      date: "2026-12-11",
      pick: { kind: "coberta", authorizationId: AUT, remainingBefore: 1, authorized: 8 },
    },
    {
      date: "2026-12-18",
      pick: { kind: "acima_do_autorizado", authorizationId: AUT, authorized: 8 },
    },
  ];

  it("só convênio, liminar e misto perguntam ao plano", () => {
    expect(usaPlano("convenio")).toBe(true);
    expect(usaPlano("misto")).toBe(true);
    expect(usaPlano("particular")).toBe(false);
    expect(usaPlano(null)).toBe(false);
  });

  it("cobertas: auto + ligar à senha; sem resposta de D: só auto", () => {
    const p = planoDeCriacao(DATAS, results, null, null);
    expect(p[0]).toEqual({
      data: "2026-12-04",
      cobertura: auto,
      depois: { tipo: "ligar", authorizationId: AUT },
    });
    expect(planoDeCriacao(DATAS, null, null, null).every((i) => i.depois === null)).toBe(true);
  });

  it("aguardando liberação: a descoberta vira pendente_autorizacao em D", () => {
    const p = planoDeCriacao(
      DATAS,
      results,
      { choice: "pendente_autorizacao", note: "pedida" },
      null,
    );
    expect(p[2].depois).toEqual({
      tipo: "decidir",
      choice: "pendente_autorizacao",
      reason: "pedida",
    });
  });

  it("só as cobertas: a descoberta não é criada", () => {
    expect(planoDeCriacao(DATAS, results, { choice: "so_cobertas" }, null)).toHaveLength(2);
  });

  it("sem cobertura com motivo vai no coverage do scheduleInput", () => {
    const p = planoDeCriacao(
      DATAS,
      results,
      { choice: "sem_cobertura", reason: "Renovação" },
      null,
    );
    expect(p[2].cobertura).toEqual({ status: "sem_cobertura", reason: "Renovação" });
    expect(p[2].depois).toBeNull();
  });

  it("particular (D2): responsável financeiro com canal, motivo e hora; senão, aguardando", () => {
    const esc = {
      choice: "particular" as const,
      guardianId: RESP,
      agreedAt: "2026-11-27T10:00:00-03:00",
      channel: "presencial_assinado" as const,
      reason: "Família optou pelo particular",
    };
    expect(planoDeCriacao(DATAS, results, esc, null, [{ id: RESP }])[2].cobertura).toEqual({
      status: "particular",
      agreedGuardianId: RESP,
      channel: "presencial_assinado",
      reason: "Família optou pelo particular",
      agreedAt: "2026-11-27T10:00:00-03:00",
    });
    const semResp = planoDeCriacao(DATAS, results, esc, null, []);
    expect(semResp[2].cobertura).toEqual(auto);
    expect(semResp[2].depois).toEqual({ tipo: "decidir", choice: "pendente_autorizacao" });
  });

  it("outra autorização e senha escolhida entre duas", () => {
    const p = planoDeCriacao(
      DATAS,
      results,
      { choice: "outra_autorizacao", authorizationId: AUT2 },
      null,
    );
    expect(p[2].depois).toEqual({ tipo: "ligar", authorizationId: AUT2 });
    const opt = {
      authorizationId: AUT2,
      specialty: "fono" as const,
      validFrom: "2026-11-01",
      validUntil: "2027-02-01",
      sessionsRemaining: 5,
      sessionsAuthorized: 8,
      remainingAfterScheduled: 5,
    };
    const duas: ResultadoDaData[] = [
      { date: "2026-12-04", pick: { kind: "escolher", options: [opt] } },
    ];
    expect(opcoesParaEscolher(duas)).toEqual([opt]);
    expect(planoDeCriacao(["2026-12-04"], duas, null, AUT2)[0].depois).toEqual({
      tipo: "ligar",
      authorizationId: AUT2,
    });
  });
});

describe("agenda (T7)", () => {
  it("segunda da semana", () => {
    expect(segundaDaSemana("2026-11-27")).toBe("2026-11-23");
    expect(segundaDaSemana("2026-11-29")).toBe("2026-11-23"); // domingo
    expect(segundaDaSemana("2026-11-23")).toBe("2026-11-23");
  });

  it("faixa de horário", () => {
    expect(faixaDeHorario("09:00:00", 50)).toBe("9h às 9h50");
  });

  it("status escrito na linha e painel sem UUID (REVISAO-DESIGN itens 1 e 4)", () => {
    expect(linhaDeStatus("08:00", 50, "agendada")).toBe("08:00 · 50 min · Agendada");
    expect(linhaDeStatus("08:00", 50, "falta_nao_justificada")).toBe(
      "08:00 · 50 min · Falta sem aviso",
    );
    expect(cabecalhoDoPainel("Criança QA Ana", "08:00", 50, "Terapeuta QA 1")).toBe(
      "Criança QA Ana · 08:00-08:50 · Terapeuta QA 1",
    );
    expect(cabecalhoDoPainel("Criança QA Ana", "08:00", 50, null)).toBe(
      "Criança QA Ana · 08:00-08:50",
    );
    expect(linhaDaSala({ location: "clinica", room_name: "Sala 2" })).toBe("Sala: Sala 2");
    expect(linhaDaSala({ location: "clinica", room_name: null })).toBe("Sala não informada");
    expect(linhaDaSala({ location: "domicilio", room_name: null })).toBe("Em casa");
  });

  it("filtros vindos do Hoje", () => {
    const s = [
      { id: "1", session_date: "2026-11-26", start_time: "09:00", status: "agendada" },
      {
        id: "2",
        session_date: "2026-11-27",
        start_time: "08:00",
        status: "agendada",
        family_confirmation: "confirmada",
      },
      {
        id: "3",
        session_date: "2026-11-27",
        start_time: "15:00",
        status: "agendada",
        coverage_status: "pendente_autorizacao",
      },
      { id: "4", session_date: "2026-11-27", start_time: "07:00", status: "realizada" },
    ];
    const ids = (f: Parameters<typeof filtrarSessoesDaAgenda>[1]) =>
      filtrarSessoesDaAgenda(s, f, HOJE, "10:00").map((x) => x.id);
    expect(ids(undefined)).toEqual(["1", "2", "3", "4"]);
    expect(ids("presenca")).toEqual(["1", "2"]);
    expect(ids("sem_confirmacao")).toEqual(["3"]);
    expect(ids("aguardando_plano")).toEqual(["3"]);
  });

  it("ver por sala: uma coluna por sala e 'Fora da clínica' para domicílio", () => {
    const sessoes = [
      { id: "a", start_time: "10:00", therapist_user_id: "t1", room_id: "s1", location: "clinica" },
      { id: "b", start_time: "09:00", therapist_user_id: "t1", room_id: "s1" },
      {
        id: "c",
        start_time: "09:00",
        therapist_user_id: "t2",
        room_id: "s1",
        location: "domicilio",
      },
    ];
    const cols = colunasDaAgenda(sessoes, "sala", {
      profissionais: [],
      salas: [
        { id: "s1", name: "Sala 1" },
        { id: "s2", name: "Sala 2" },
        { id: "s3", name: "Sala 3", active: false },
      ],
    });
    expect(cols.map((c) => c.titulo)).toEqual(["Sala 1", "Sala 2", "Fora da clínica"]);
    expect(cols[0].sessoes.map((x) => x.id)).toEqual(["b", "a"]);
    expect(cols[2].id).toBe(COLUNA_FORA_DA_CLINICA);
    expect(cols[2].sessoes.map((x) => x.id)).toEqual(["c"]);
  });

  it("ver por profissional: nome, nunca o ID", () => {
    const cols = colunasDaAgenda(
      [{ id: "a", start_time: "09:00", therapist_user_id: "uuid-sem-cadastro", room_id: null }],
      "profissional",
      {
        profissionais: [
          { userId: "t2", nome: "Bruno" },
          { userId: "t1", nome: "Ana" },
        ],
        salas: [],
      },
    );
    expect(cols.map((c) => c.titulo)).toEqual(["Ana", "Bruno", "Profissional fora da equipe"]);
    expect(cols.some((c) => c.titulo.includes("uuid"))).toBe(false);
  });
});
