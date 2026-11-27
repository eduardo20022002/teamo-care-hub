import { describe, it, expect } from "vitest";
import {
  avaliarCobertura,
  datasComConflito,
  diaDaSemanaISO,
  encontrarConflitos,
  gerarDatas,
  mensagensDeConflito,
  planoDeCriacao,
  proximoHorarioLivre,
  resumoDoAgendamento,
  salasLivres,
  textoSemCobertura,
  type AutorizacaoResumo,
  type PedidoAgendamento,
  type Sala,
  type SessaoExistente,
} from "./agendamento";

const BRUNO = "11111111-1111-4111-8111-111111111111";
const OUTRA_PROF = "22222222-2222-4222-8222-222222222222";
const SALAS: Sala[] = [
  { id: "s1", name: "Sala 1" },
  { id: "s2", name: "Sala 2" },
  { id: "s3", name: "Sala 3" },
  { id: "s4", name: "Sala 4" },
  { id: "s5", name: "Sala 5", active: false },
];

function pedido(extra: Partial<PedidoAgendamento> = {}): PedidoAgendamento {
  return {
    patientId: "pac-1",
    patientName: "Criança QA 1",
    therapistId: BRUNO,
    therapistName: "Bruno",
    local: "clinica",
    roomId: "s2",
    roomName: "Sala 2",
    diaDaSemana: 5,
    horario: "09:00",
    duracao: 50,
    repetir: "semanal",
    aPartirDe: "2026-12-04",
    semanas: 8,
    ...extra,
  };
}

let seq = 0;
function sessao(extra: Partial<SessaoExistente>): SessaoExistente {
  seq += 1;
  return {
    id: `sess-${seq}`,
    session_date: "2026-12-04",
    start_time: "09:00:00",
    duration_minutes: 50,
    therapist_user_id: OUTRA_PROF,
    room_id: "s9",
    patient_id: "pac-outra",
    patient_name: "Outra Criança Secreta",
    status: "agendada",
    ...extra,
  };
}

const OITO_SEXTAS = [
  "2026-12-04",
  "2026-12-11",
  "2026-12-18",
  "2026-12-25",
  "2027-01-01",
  "2027-01-08",
  "2027-01-15",
  "2027-01-22",
];

describe("gerarDatas", () => {
  it("04/12/2026 é sexta", () => {
    expect(diaDaSemanaISO("2026-12-04")).toBe(5);
  });

  it("gera 8 sextas a partir de 04/12", () => {
    expect(gerarDatas(pedido())).toEqual(OITO_SEXTAS);
  });

  it("alinha ao dia da semana quando 'A partir de' cai em outro dia", () => {
    // 2026-11-30 é segunda; a primeira sexta é 04/12.
    const datas = gerarDatas(pedido({ aPartirDe: "2026-11-30", semanas: 2 }));
    expect(datas).toEqual(["2026-12-04", "2026-12-11"]);
    expect(datas.every((d) => diaDaSemanaISO(d) === 5)).toBe(true);
  });

  it("mantém o mesmo dia quando 'A partir de' já é o dia escolhido", () => {
    expect(gerarDatas(pedido({ diaDaSemana: 1, aPartirDe: "2026-11-30", semanas: 1 }))).toEqual([
      "2026-11-30",
    ]);
  });

  it("'Só uma vez' gera uma data só", () => {
    expect(gerarDatas(pedido({ repetir: "uma", semanas: 8 }))).toEqual(["2026-12-04"]);
  });

  it("'Até a data' para na data informada (inclusive)", () => {
    expect(gerarDatas(pedido({ ateData: "2026-12-25" }))).toEqual([
      "2026-12-04",
      "2026-12-11",
      "2026-12-18",
      "2026-12-25",
    ]);
  });

  it("limita a quantidade de semanas entre 1 e 26", () => {
    expect(gerarDatas(pedido({ semanas: 40 }))).toHaveLength(26);
    expect(gerarDatas(pedido({ semanas: 0 }))).toHaveLength(1);
  });

  it("atravessa a virada do ano sem depender do fuso", () => {
    expect(gerarDatas(pedido({ aPartirDe: "2026-12-25", semanas: 2 }))).toEqual([
      "2026-12-25",
      "2027-01-01",
    ]);
  });
});

describe("encontrarConflitos", () => {
  it("acha conflito de profissional", () => {
    const c = encontrarConflitos(pedido(), ["2026-12-04"], [sessao({ therapist_user_id: BRUNO })]);
    expect(c.map((x) => x.tipo)).toEqual(["profissional"]);
  });

  it("acha conflito de sala", () => {
    const c = encontrarConflitos(pedido(), ["2026-12-04"], [sessao({ room_id: "s2" })]);
    expect(c.map((x) => x.tipo)).toEqual(["sala"]);
  });

  it("acha conflito da criança pelo patient_id", () => {
    const c = encontrarConflitos(
      pedido(),
      ["2026-12-04"],
      [sessao({ patient_id: "pac-1", patient_name: "Outro nome" })],
    );
    expect(c.map((x) => x.tipo)).toEqual(["crianca"]);
  });

  it("sem patient_id, compara o nome sem acento e sem maiúscula", () => {
    const c = encontrarConflitos(
      pedido({ patientName: "João Lúcio" }),
      ["2026-12-04"],
      [sessao({ patient_id: null, patient_name: "  joao  lucio " })],
    );
    expect(c.map((x) => x.tipo)).toEqual(["crianca"]);
  });

  it("encostar no fim ou no começo não é conflito", () => {
    const antes = sessao({ therapist_user_id: BRUNO, start_time: "08:10", duration_minutes: 50 }); // 8h10 às 9h
    const depois = sessao({ therapist_user_id: BRUNO, start_time: "09:50" }); // começa quando a nova acaba
    expect(encontrarConflitos(pedido(), ["2026-12-04"], [antes, depois])).toEqual([]);
  });

  it("um minuto de sobreposição já é conflito", () => {
    const s = sessao({ therapist_user_id: BRUNO, start_time: "09:49" });
    expect(encontrarConflitos(pedido(), ["2026-12-04"], [s])).toHaveLength(1);
    const s2 = sessao({ therapist_user_id: BRUNO, start_time: "08:11", duration_minutes: 50 });
    expect(encontrarConflitos(pedido(), ["2026-12-04"], [s2])).toHaveLength(1);
  });

  it("ignora sessões canceladas", () => {
    const c = encontrarConflitos(
      pedido(),
      ["2026-12-04"],
      [
        sessao({ therapist_user_id: BRUNO, status: "cancelada_clinica" }),
        sessao({ room_id: "s2", status: "cancelada_terapeuta" }),
      ],
    );
    expect(c).toEqual([]);
  });

  it("ignora outras datas", () => {
    expect(
      encontrarConflitos(
        pedido(),
        ["2026-12-04"],
        [sessao({ therapist_user_id: BRUNO, session_date: "2026-12-05" })],
      ),
    ).toEqual([]);
  });

  it("sala não conta fora da clínica", () => {
    const c = encontrarConflitos(
      pedido({ local: "domicilio", roomId: "s2" }),
      ["2026-12-04"],
      [sessao({ room_id: "s2" })],
    );
    expect(c).toEqual([]);
  });
});

describe("mensagensDeConflito", () => {
  it("profissional: texto do doc 52 com o próximo horário livre", () => {
    const existentes = [sessao({ therapist_user_id: BRUNO })];
    const datas = ["2026-12-04"];
    const msgs = mensagensDeConflito(
      pedido(),
      datas,
      encontrarConflitos(pedido(), datas, existentes),
      existentes,
      SALAS,
    );
    expect(msgs).toEqual([
      {
        texto:
          "Bruno já tem sessão na sexta, 04/12, às 9h. Próximo horário livre de Bruno na sexta: 10h.",
        sugestaoHorario: "10:00",
      },
    ]);
  });

  it("sala: texto do doc 52 com as salas livres (sem sala inativa)", () => {
    const existentes = [sessao({ room_id: "s2" }), sessao({ room_id: "s3" })];
    const datas = ["2026-12-04"];
    const msgs = mensagensDeConflito(
      pedido(),
      datas,
      encontrarConflitos(pedido(), datas, existentes),
      existentes,
      SALAS,
    );
    expect(msgs.map((m) => m.texto)).toEqual([
      "A Sala 2 está ocupada na sexta, 04/12, às 9h. Livres nesse horário: Sala 1, Sala 4.",
    ]);
  });

  it("criança: usa a especialidade da outra sessão", () => {
    const existentes = [
      sessao({ patient_id: "pac-1", patient_name: "Criança QA 1", especialidade: "to" }),
    ];
    const datas = ["2026-12-04"];
    const msgs = mensagensDeConflito(
      pedido(),
      datas,
      encontrarConflitos(pedido(), datas, existentes),
      existentes,
      SALAS,
    );
    expect(msgs.map((m) => m.texto)).toEqual([
      "Criança QA 1 já tem TO às 9h na sexta, 04/12. Escolha outro horário.",
    ]);
  });

  it("conflito de profissional ou sala nunca mostra o nome de outra criança", () => {
    const existentes = [sessao({ therapist_user_id: BRUNO, room_id: "s2" })];
    const datas = ["2026-12-04"];
    const msgs = mensagensDeConflito(
      pedido(),
      datas,
      encontrarConflitos(pedido(), datas, existentes),
      existentes,
      SALAS,
    );
    expect(msgs).toHaveLength(2);
    for (const m of msgs) expect(m.texto).not.toContain("Outra Criança Secreta");
  });

  it("conflito em parte das semanas: lista as datas", () => {
    const existentes = ["2026-12-11", "2026-12-18", "2027-01-08"].map((d) =>
      sessao({ session_date: d, therapist_user_id: BRUNO }),
    );
    const conflitos = encontrarConflitos(pedido(), OITO_SEXTAS, existentes);
    expect(datasComConflito(conflitos)).toEqual(["2026-12-11", "2026-12-18", "2027-01-08"]);
    const msgs = mensagensDeConflito(pedido(), OITO_SEXTAS, conflitos, existentes, SALAS);
    expect(msgs[0].texto).toBe("3 das 8 sessões têm conflito (11/12, 18/12 e 08/01).");
    expect(msgs[1].texto).toContain("Bruno já tem sessão na sexta, 11/12, às 9h.");
  });

  it("sem conflito, nenhuma mensagem", () => {
    expect(mensagensDeConflito(pedido(), OITO_SEXTAS, [], [], SALAS)).toEqual([]);
  });
});

describe("proximoHorarioLivre e salasLivres", () => {
  it("pula horários ocupados de 30 em 30 minutos", () => {
    const existentes = [
      sessao({ therapist_user_id: BRUNO, start_time: "09:00", duration_minutes: 50 }),
      sessao({ therapist_user_id: BRUNO, start_time: "10:00", duration_minutes: 60 }),
    ];
    expect(proximoHorarioLivre(BRUNO, "2026-12-04", "09:00", 50, existentes)).toBe("11:00");
  });

  it("ignora sessões de outra pessoa e canceladas", () => {
    const existentes = [
      sessao({ therapist_user_id: OUTRA_PROF, start_time: "09:30" }),
      sessao({ therapist_user_id: BRUNO, start_time: "09:30", status: "cancelada_clinica" }),
    ];
    expect(proximoHorarioLivre(BRUNO, "2026-12-04", "09:00", 50, existentes)).toBe("09:30");
  });

  it("devolve null quando o dia acaba", () => {
    expect(proximoHorarioLivre(BRUNO, "2026-12-04", "19:00", 50, [])).toBeNull();
  });

  it("salasLivres tira a ocupada, a inativa e a sala pedida", () => {
    const existentes = [sessao({ room_id: "s3", start_time: "09:30" })];
    expect(
      salasLivres(SALAS, "2026-12-04", "09:00", 50, existentes, "s2").map((s) => s.name),
    ).toEqual(["Sala 1", "Sala 4"]);
  });
});

describe("resumoDoAgendamento", () => {
  it("texto exato do doc 52", () => {
    expect(resumoDoAgendamento(pedido(), gerarDatas(pedido()))).toBe(
      "Vamos marcar 8 sessões: sextas, 9h às 9h50, de 04/12 a 22/01, com Bruno, na Sala 2.",
    );
  });

  it("uma sessão só", () => {
    const p = pedido({ repetir: "uma" });
    expect(resumoDoAgendamento(p, gerarDatas(p))).toBe(
      "Vamos marcar 1 sessão: sexta, 04/12, 9h às 9h50, com Bruno, na Sala 2.",
    );
  });

  it("fora da clínica não cita sala", () => {
    const p = pedido({ local: "domicilio", semanas: 2 });
    expect(resumoDoAgendamento(p, gerarDatas(p))).toBe(
      "Vamos marcar 2 sessões: sextas, 9h às 9h50, de 04/12 a 11/12, com Bruno, no domicílio.",
    );
  });

  it("sem datas, vazio", () => {
    expect(resumoDoAgendamento(pedido(), [])).toBe("");
  });
});

describe("cobertura do plano (DX-05)", () => {
  const AUT: AutorizacaoResumo = {
    id: "aut-1",
    plano: "Plano QA",
    restantes: 12,
    validaAte: "2027-01-15",
    especialidade: "fono",
  };
  // 8 sextas a partir de 11/12: as duas últimas (22/01 e 29/01) ficam depois de 15/01.
  const DATAS = gerarDatas(pedido({ aPartirDe: "2026-12-11" }));

  it("12 sessões até 15/01, 8 datas e 2 depois do vencimento: texto do doc 52", () => {
    const r = avaliarCobertura("convenio", DATAS, AUT);
    expect(r.tipo).toBe("parcial");
    if (r.tipo !== "parcial") return;
    expect(r.cobertas).toHaveLength(6);
    expect(r.descobertas).toEqual(["2027-01-22", "2027-01-29"]);
    expect(r.depoisDoVencimento).toBe(2);
    expect(textoSemCobertura(r, DATAS.length, "Fono")).toEqual({
      titulo: "A liberação do plano não cobre todas as sessões",
      texto:
        "O plano liberou 12 sessões de Fono até 15/01. Destas 8, 2 ficam depois do vencimento. O que fazer com elas?",
      permiteSoCobertas: true,
    });
  });

  it("saldo menor que as datas: as do fim passam do saldo", () => {
    const r = avaliarCobertura("convenio", OITO_SEXTAS, {
      ...AUT,
      restantes: 6,
      validaAte: "2027-06-30",
    });
    expect(r.tipo).toBe("parcial");
    if (r.tipo !== "parcial") return;
    expect(r.descobertas).toEqual(["2027-01-15", "2027-01-22"]);
    expect(textoSemCobertura(r, 8)?.texto).toContain("Destas 8, 2 passam do saldo liberado.");
  });

  it("tudo coberto não mostra alerta", () => {
    const r = avaliarCobertura("convenio", OITO_SEXTAS, { ...AUT, validaAte: "2027-06-30" });
    expect(r.tipo).toBe("coberta");
    expect(textoSemCobertura(r, 8)).toBeNull();
  });

  it("particular ou forma desconhecida: não se aplica", () => {
    expect(avaliarCobertura("particular", OITO_SEXTAS, null).tipo).toBe("nao_se_aplica");
    expect(avaliarCobertura(null, OITO_SEXTAS, null).tipo).toBe("nao_se_aplica");
  });

  it("plano sem autorização: título próprio e sem 'Marcar só as cobertas'", () => {
    const r = avaliarCobertura("convenio", OITO_SEXTAS, null);
    expect(r.tipo).toBe("sem_autorizacao");
    const t = textoSemCobertura(r, 8);
    expect(t?.titulo).toBe("Esta criança não tem liberação do plano cadastrada");
    expect(t?.permiteSoCobertas).toBe(false);
  });

  describe("planoDeCriacao", () => {
    const r = avaliarCobertura("convenio", DATAS, AUT);

    it("aguardando: as descobertas ficam pendentes", () => {
      const p = planoDeCriacao(DATAS, [], r, "aguardando");
      expect(p).toHaveLength(8);
      expect(p.filter((x) => x.cobertura === "coberta")).toHaveLength(6);
      expect(p.filter((x) => x.cobertura === "pendente_autorizacao").map((x) => x.data)).toEqual([
        "2027-01-22",
        "2027-01-29",
      ]);
    });

    it("só as cobertas: 6 sessões", () => {
      const p = planoDeCriacao(DATAS, [], r, "so_cobertas");
      expect(p).toHaveLength(6);
      expect(p.every((x) => x.cobertura === "coberta")).toBe(true);
    });

    it("particular: as descobertas ficam particular", () => {
      const p = planoDeCriacao(DATAS, [], r, "particular");
      expect(p.filter((x) => x.cobertura === "particular").map((x) => x.data)).toEqual([
        "2027-01-22",
        "2027-01-29",
      ]);
    });

    it("datas puladas por conflito não entram", () => {
      const p = planoDeCriacao(DATAS, ["2026-12-18"], r, "aguardando");
      expect(p).toHaveLength(7);
      expect(p.map((x) => x.data)).not.toContain("2026-12-18");
    });

    it("sem cobertura a avaliar: nao_verificada", () => {
      const p = planoDeCriacao(DATAS, [], { tipo: "nao_se_aplica" }, "aguardando");
      expect(p.every((x) => x.cobertura === "nao_verificada")).toBe(true);
    });
  });
});
