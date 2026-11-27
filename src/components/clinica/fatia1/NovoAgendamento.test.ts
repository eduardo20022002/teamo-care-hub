// Regras puras do Novo agendamento e da Agenda. Sem jsdom: o componente em si
// (Dialog/Drawer em portal) não renderiza no servidor, então testamos as peças
// que decidem o que aparece e o que é enviado.
import { describe, it, expect } from "vitest";
import {
  blocosDeCriacao,
  diasNoIntervalo,
  errosDoPasso,
  escolherAutorizacao,
  filtrarPorNome,
  formularioInicial,
  motivoParaNaoContinuar,
  pedidoDoFormulario,
  primeiroCampoComErro,
  semanasAteOFim,
  temDataEHora,
  textoDeSucesso,
  textoDoErroAoSalvar,
  validarFormulario,
  ERRO_AO_SALVAR,
} from "./novoAgendamentoRegras";
import {
  colunasDaAgenda,
  COLUNA_FORA_DA_CLINICA,
  faixaDeHorario,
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

  it("data no passado e semanas fora de 1 a 26", () => {
    const f = {
      ...formularioInicial(HOJE),
      patientId: "p",
      therapistId: "t",
      roomId: "r",
      diaDaSemana: "5",
      horario: "09:00",
    };
    expect(validarFormulario({ ...f, aPartirDe: "2026-11-26" }, HOJE).aPartirDe).toBe(
      "Escolha uma data de hoje em diante.",
    );
    expect(validarFormulario({ ...f, semanas: 27 }, HOJE).semanas).toBe(
      "Escolha de 1 a 26 semanas.",
    );
    expect(validarFormulario({ ...f, semanas: Number.NaN }, HOJE).semanas).toBeDefined();
    expect(validarFormulario({ ...f, repetir: "uma", semanas: 0 }, HOJE)).toEqual({});
  });

  it("erros por passo do celular", () => {
    const e = validarFormulario(formularioInicial(HOJE), HOJE);
    expect(Object.keys(errosDoPasso(e, 1))).toEqual(["patientId", "therapistId"]);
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

describe("criação no servidor atual", () => {
  it("datas seguidas com a mesma cobertura viram um bloco; pulo de semana abre outro", () => {
    const blocos = blocosDeCriacao([
      { data: "2026-12-04", cobertura: "coberta" },
      { data: "2026-12-25", cobertura: "coberta" },
      { data: "2027-01-01", cobertura: "coberta" },
      { data: "2027-01-15", cobertura: "pendente_autorizacao" },
      { data: "2026-12-11", cobertura: "coberta" },
      { data: "2027-01-22", cobertura: "pendente_autorizacao" },
      { data: "2027-01-08", cobertura: "particular" },
    ]);
    expect(blocos.map((b) => [b.inicio, b.fim, b.cobertura, b.datas.length])).toEqual([
      ["2026-12-04", "2026-12-11", "coberta", 2],
      ["2026-12-25", "2027-01-01", "coberta", 2],
      ["2027-01-08", "2027-01-08", "particular", 1],
      ["2027-01-15", "2027-01-22", "pendente_autorizacao", 2],
    ]);
  });

  it("weeksAhead alcança o fim do bloco contando de hoje", () => {
    expect(semanasAteOFim("2026-11-27", "2026-11-27")).toBe(2);
    expect(semanasAteOFim("2026-11-27", "2027-01-22")).toBe(10);
    expect(semanasAteOFim("2026-11-27", "2028-12-31")).toBe(52);
    expect(diasNoIntervalo("2026-12-04", "2027-01-22")).toBe(50);
  });

  it("textos de sucesso e de erro", () => {
    expect(textoDeSucesso(8)).toBe("8 sessões marcadas.");
    expect(textoDeSucesso(1)).toBe("1 sessão marcada.");
    expect(textoDoErroAoSalvar("duplicate key value")).toBe(ERRO_AO_SALVAR);
    expect(textoDoErroAoSalvar("PREMIUM_REQUIRED:clinica-sessoes")).toContain("plano Premium");
    expect(textoDoErroAoSalvar("PREMIUM_REQUIRED:clinica-sessoes")).not.toContain(
      "PREMIUM_REQUIRED",
    );
  });
});

describe("particular exige concordância", () => {
  it("Continuar fica bloqueado com motivo até marcar a caixa e dizer quem e quando", () => {
    expect(
      motivoParaNaoContinuar("aguardando", { concordou: false, quem: "", quando: "" }),
    ).toBeNull();
    expect(
      motivoParaNaoContinuar("particular", { concordou: false, quem: "Mãe", quando: HOJE }),
    ).toContain("marque a caixa");
    expect(
      motivoParaNaoContinuar("particular", { concordou: true, quem: " ", quando: HOJE }),
    ).toContain("quem concordou");
    expect(
      motivoParaNaoContinuar("particular", {
        concordou: true,
        quem: "Pessoa responsável",
        quando: HOJE,
      }),
    ).toBeNull();
  });
});

describe("escolherAutorizacao", () => {
  const base = {
    patient_profile_id: "p1",
    insurance_plan: "Plano",
    sessions_remaining: 10,
    status: "ativa",
  };
  it("pega a ativa da criança com vencimento mais distante", () => {
    const a = escolherAutorizacao(
      [
        { ...base, id: "a", valid_until: "2027-01-15" },
        { ...base, id: "b", valid_until: "2027-03-01", sessions_remaining: 4 },
        { ...base, id: "c", valid_until: "2027-06-01", status: "vencida" },
        { ...base, id: "d", valid_until: "2027-09-01", patient_profile_id: "p2" },
        { ...base, id: "e", valid_until: "2027-12-01", archived: true },
      ],
      "p1",
      HOJE,
    );
    expect(a).toEqual({
      id: "b",
      plano: "Plano",
      restantes: 4,
      validaAte: "2027-03-01",
      especialidade: null,
    });
  });
  it("nenhuma ativa: null", () => {
    expect(
      escolherAutorizacao([{ ...base, id: "a", valid_until: "2026-11-01" }], "p1", HOJE),
    ).toBeNull();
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
