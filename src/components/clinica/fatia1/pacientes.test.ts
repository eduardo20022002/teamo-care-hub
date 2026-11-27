import { describe, it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  patientInput,
  type PatientDetail,
  type PatientListItem,
  type Result,
} from "@/types/fatia1";
import {
  MSG,
  TEXTOS_FAMILIA,
  TEXTOS_FICHA,
  acharDuplicado,
  cpfValido,
  dataBR,
  diaMes,
  ehDoPaciente,
  errosDoPatientInput,
  etiquetaFamilia,
  filtrarPacientes,
  formatarCelular,
  formularioVazio,
  idadeTexto,
  mascararCpf,
  mascararEmail,
  normalizarTexto,
  paraPatientInput,
  textoArquivado,
  textoConectada,
  textoConviteAtivo,
  textoConviteCriado,
  textoConviteEnviado,
  textoDesfeita,
  textoDuplicado,
  textoSemResultado,
  textoValidadeConvite,
  textoWhatsApp,
  tituloArquivar,
  tituloConvite,
  tituloDesfazer,
  validarCelular,
  validarEmail,
  validarFormPaciente,
  validarNascimento,
  type FormPaciente,
} from "./pacientes";
import type { PacienteResumo } from "./pacientes-contrato";
import { PacienteLinhaConteudo } from "./PacienteLinha";
import {
  MOTIVO_ARQUIVAR_PADRAO,
  criarGatewayFatia1,
  linkDoConvite,
  paraFalha,
  type FnsFatia1,
} from "./pacientes-gateway-fatia1";
import { responsaveisConvidaveis } from "./ConviteFamiliaDialog";

const HOJE = "2026-11-27";
const CLINICA = "11111111-1111-4111-8111-111111111111";

const lista: PacienteResumo[] = Array.from({ length: 10 }, (_, i) => ({
  id: `p${i + 1}`,
  nome: `Criança QA ${i + 1}`,
  nascimento: "2020-05-03",
  especialidades: i % 2 ? ["fono"] : ["aba", "to"],
  formaPagamento: "convenio",
  familiaConectada: i < 3,
}));

function formValido(): FormPaciente {
  return {
    ...formularioVazio(),
    nome: "Criança QA 11",
    nascimento: "2021-02-10",
    diagnostico: "TEA em investigação",
    especialidades: ["fono"],
    responsaveis: [
      {
        nome: "Ana QA",
        parentesco: "Mãe",
        celular: "(81) 99999-1234",
        email: "ana@exemplo.com",
        legal: true,
        financeiro: true,
      },
    ],
    formaPagamento: "particular",
  };
}

describe("busca e filtros (T2)", () => {
  it("ignora acento e maiúscula: 'crianca qa 3' acha 'Criança QA 3'", () => {
    const r = filtrarPacientes(lista, { busca: "crianca qa 3" });
    expect(r.map((p) => p.nome)).toEqual(["Criança QA 3"]);
  });
  it("normaliza espaços e acentos", () => {
    expect(normalizarTexto("  CRIANÇA   Qá ")).toBe("crianca qa");
  });
  it("busca vazia devolve todos", () => {
    expect(filtrarPacientes(lista, { busca: "  " })).toHaveLength(10);
  });
  it("filtra por especialidade e por família não conectada", () => {
    expect(filtrarPacientes(lista, { especialidade: "fono" })).toHaveLength(5);
    expect(filtrarPacientes(lista, { soFamiliaNaoConectada: true })).toHaveLength(7);
  });
  it("não trata 'não sei' como 'não conectada'", () => {
    const semDado: PacienteResumo[] = [{ id: "x", nome: "Criança QA 1" }];
    expect(filtrarPacientes(semDado, { soFamiliaNaoConectada: true })).toHaveLength(0);
    expect(etiquetaFamilia(semDado[0])).toBeNull();
    expect(etiquetaFamilia({ familiaConectada: true })).toBe("Família conectada");
    expect(etiquetaFamilia({ familiaConectada: false })).toBe("Família não conectada");
  });
  it("texto de busca sem resultado", () => {
    expect(textoSemResultado("Teo")).toBe(
      "Nenhum paciente com 'Teo'. Confira a grafia ou cadastre um novo.",
    );
  });
});

describe("idade", () => {
  it("anos inteiros a partir de 3 anos", () => {
    expect(idadeTexto("2022-11-27", HOJE)).toBe("4 anos");
    expect(idadeTexto("2022-11-28", HOJE)).toBe("3 anos");
  });
  it("ano e meses abaixo de 3 anos", () => {
    expect(idadeTexto("2025-08-20", HOJE)).toBe("1 ano e 3 meses");
    expect(idadeTexto("2024-11-27", HOJE)).toBe("2 anos");
  });
  it("só meses no primeiro ano", () => {
    expect(idadeTexto("2026-03-27", HOJE)).toBe("8 meses");
    expect(idadeTexto("2026-10-20", HOJE)).toBe("1 mês");
    expect(idadeTexto("2026-11-20", HOJE)).toBe("Menos de 1 mês");
  });
  it("futura, inválida ou vazia: null", () => {
    expect(idadeTexto("2026-11-28", HOJE)).toBeNull();
    expect(idadeTexto("2026-02-31", HOJE)).toBeNull();
    expect(idadeTexto(null, HOJE)).toBeNull();
  });
});

describe("datas", () => {
  it("formata dia/mês/ano e dia/mês no fuso de São Paulo", () => {
    expect(dataBR("2020-05-03")).toBe("03/05/2020");
    expect(diaMes("2026-12-04")).toBe("04/12");
    // 02:30 UTC do dia 28 ainda é dia 27 em São Paulo.
    expect(diaMes("2026-11-28T02:30:00Z")).toBe("27/11");
  });
});

describe("máscaras", () => {
  it("CPF mostra só os 2 últimos números", () => {
    expect(mascararCpf("123.456.789-12")).toBe("***.***.***-12");
    expect(mascararCpf("123")).toBeNull();
  });
  it("e-mail mostra só a primeira letra", () => {
    expect(mascararEmail("Ana@Exemplo.com")).toBe("a***@exemplo.com");
    expect(mascararEmail("")).toBe("***");
  });
  it("celular formatado aceita colar com +55", () => {
    expect(formatarCelular("81999991234")).toBe("(81) 99999-1234");
    expect(formatarCelular("+55 81 99999-1234")).toBe("(81) 99999-1234");
  });
  it("CPF com dígitos verificadores", () => {
    expect(cpfValido("529.982.247-25")).toBe(true);
    expect(cpfValido("529.982.247-24")).toBe(false);
    expect(cpfValido("111.111.111-11")).toBe(false);
  });
});

describe("validação de campos (T3)", () => {
  it("celular exige DDD", () => {
    expect(validarCelular("99999-1234")).toBe("Escreva o celular com DDD, como (81) 90000-0000.");
    expect(validarCelular("(81) 99999-1234")).toBeNull();
    expect(validarCelular("+55 (81) 99999-1234")).toBeNull();
    expect(validarCelular("(01) 99999-1234")).toBe(MSG.celular);
  });
  it("nascimento não pode ser futuro", () => {
    expect(validarNascimento("2026-11-28", HOJE)).toBe(MSG.nascimentoFuturo);
    expect(validarNascimento("", HOJE)).toBe(MSG.nascimentoVazio);
    expect(validarNascimento("2026-11-27", HOJE)).toBeNull();
  });
  it("e-mail é opcional, mas precisa ser válido", () => {
    expect(validarEmail("")).toBeNull();
    expect(validarEmail("ana@exemplo")).toBe(MSG.email);
  });
  it("formulário vazio aponta os obrigatórios na ordem da página", () => {
    const e = validarFormPaciente(formularioVazio(), HOJE);
    expect(Object.keys(e)).toEqual([
      "nome",
      "nascimento",
      "diagnostico",
      "especialidades",
      "responsaveis.0.nome",
      "responsaveis.0.parentesco",
      "responsaveis.0.celular",
      "responsaveis.0.legal",
      "formaPagamento",
    ]);
    expect(e.nome).toBe("Escreva o nome da criança.");
  });
  it("só obrigatórios basta (UX52-T3-01), sem e-mail também", () => {
    expect(validarFormPaciente(formValido(), HOJE)).toEqual({});
    const semEmail = formValido();
    semEmail.responsaveis[0].email = "";
    expect(validarFormPaciente(semEmail, HOJE)).toEqual({});
  });
  it("plano de saúde e liminar pedem o CID (patientInput); particular não", () => {
    const f = { ...formValido(), formaPagamento: "convenio" as const };
    expect(validarFormPaciente(f, HOJE).cid).toBe(MSG.cid);
    expect(validarFormPaciente({ ...f, cid: "F84 0" }, HOJE).cid).toBe(MSG.cidInvalido);
    expect(validarFormPaciente({ ...f, formaPagamento: "liminar", cid: "f84.0" }, HOJE)).toEqual(
      {},
    );
    expect(paraPatientInput({ ...f, cid: "f84.0" }, CLINICA).cid).toBe("F84.0");
    // Particular: CID escondido não vai ao servidor.
    expect(paraPatientInput({ ...formValido(), cid: "F84.0" }, CLINICA).cid).toBeNull();
  });
  it("pede pelo menos um responsável legal", () => {
    const f = formValido();
    f.responsaveis[0].legal = false;
    expect(validarFormPaciente(f, HOJE)["responsaveis.0.legal"]).toBe(
      "Marque pelo menos um responsável legal.",
    );
  });
  it("responsável extra em branco é ignorado; preenchido pela metade, não", () => {
    const f = formValido();
    f.responsaveis.push({
      nome: "",
      parentesco: "",
      celular: "",
      email: "",
      legal: false,
      financeiro: false,
    });
    expect(validarFormPaciente(f, HOJE)).toEqual({});
    expect(paraPatientInput(f, CLINICA).guardians).toHaveLength(1);
    f.responsaveis[1].nome = "Bia QA";
    expect(validarFormPaciente(f, HOJE)["responsaveis.1.parentesco"]).toBe(MSG.parentesco);
  });
  it("CPF da criança, quando preenchido, precisa ser válido", () => {
    const f = { ...formValido(), cpf: "123" };
    expect(validarFormPaciente(f, HOJE).cpf).toBe(MSG.cpf);
    const ok = { ...formValido(), cpf: "529.982.247-25" };
    expect(paraPatientInput(ok, CLINICA).childCpf).toBe("52998224725");
  });
  it("entrada do servidor sai limpa e passa no patientInput do contrato A", () => {
    const f = { ...formValido(), endereco: " Rua QA, 1 ", escola: "" };
    f.responsaveis[0].email = " Ana@Exemplo.com ";
    const n = paraPatientInput(f, CLINICA);
    expect(n.guardians[0].phone).toBe("81999991234");
    expect(n.guardians[0].email).toBe("ana@exemplo.com");
    expect(n.guardians[0].isLegalGuardian).toBe(true);
    expect(n.birthdate).toBe("2021-02-10");
    expect(n.school).toBeNull();
    expect(n.address).toEqual({ endereco: "Rua QA, 1" });
    const r = patientInput.safeParse(n);
    expect(r.success).toBe(true);
  });
  it("erros do patientInput viram mensagens nos campos da tela", () => {
    const f = { ...formValido(), diagnostico: "x", formaPagamento: "convenio" as const };
    f.responsaveis.push({
      nome: "",
      parentesco: "",
      celular: "",
      email: "",
      legal: false,
      financeiro: false,
    });
    f.responsaveis.push({
      nome: "Bia QA",
      parentesco: "a",
      celular: "",
      email: "",
      legal: false,
      financeiro: false,
    });
    const r = patientInput.safeParse(paraPatientInput(f, CLINICA));
    expect(r.success).toBe(false);
    if (r.success) return;
    const e = errosDoPatientInput(r.error.issues, f);
    expect(e.diagnostico).toBe(MSG.diagnosticoCurto);
    expect(e.cid).toBe(MSG.cid);
    // O 3º da tela é o 2º enviado (o 2º estava em branco e saiu).
    expect(e["responsaveis.2.parentesco"]).toBe(MSG.parentesco);
    const semLegal = formValido();
    semLegal.responsaveis[0].legal = false;
    const r2 = patientInput.safeParse(paraPatientInput(semLegal, CLINICA));
    expect(r2.success).toBe(false);
    if (r2.success) return;
    expect(errosDoPatientInput(r2.error.issues, semLegal)["responsaveis.0.legal"]).toBe(
      MSG.responsavelLegal,
    );
  });
});

describe("duplicidade (T3)", () => {
  it("texto final", () => {
    expect(textoDuplicado("Criança QA 1", "2020-05-03")).toBe(
      "Já existe Criança QA 1, nascida em 03/05/2020. É a mesma criança?",
    );
  });
  it("acha mesmo nome e nascimento, ignorando acento", () => {
    expect(acharDuplicado(lista, "crianca qa 1", "2020-05-03")?.id).toBe("p1");
    expect(acharDuplicado(lista, "Criança QA 1", "2020-05-04")).toBeNull();
  });
});

describe("convite (T5) e família (T4, T12)", () => {
  it("texto do WhatsApp não tem nome da criança nem dado clínico", () => {
    const t = textoWhatsApp("Clínica QA", "https://app/convite/abc");
    expect(t).toBe(
      "Olá. A Clínica QA convidou você para acompanhar as sessões pelo app TEAmo. Para ver e aceitar: https://app/convite/abc",
    );
    expect(t).not.toMatch(/Criança|\bTEA\b|\bCID\b|diagn/i);
  });
  it("textos do convite", () => {
    expect(textoConviteCriado("a***@exemplo.com")).toBe(
      "Convite criado. Envie o link para a família pelo WhatsApp ou outro canal. Ele vale por 7 dias e só funciona com o e-mail a***@exemplo.com.",
    );
    expect(textoConviteAtivo("2026-12-04T15:00:00Z")).toBe(
      "Já existe um convite válido até 04/12.",
    );
    expect(tituloConvite("Criança QA 1")).toBe("Convidar a família da Criança QA 1");
    expect(
      textoConviteEnviado("a***@exemplo.com", "2026-11-27T12:00:00Z", "2026-12-04T12:00:00Z"),
    ).toBe("Convite enviado para a***@exemplo.com em 27/11. Vale até 04/12.");
  });
  it("textos da família e do desfazer", () => {
    expect(TEXTOS_FAMILIA.semVinculo).toBe("A família ainda não acompanha pelo app.");
    expect(textoConectada("2026-11-27T13:00:00Z", "Ana QA")).toBe(
      "Família conectada desde 27/11 por Ana QA.",
    );
    expect(textoDesfeita("2026-11-27T13:00:00Z", "Ana QA")).toBe(
      "Conexão desfeita por Ana QA em 27/11.",
    );
    expect(textoDesfeita("2026-11-27T13:00:00Z", null, "familia")).toBe(
      "Conexão desfeita pela família em 27/11.",
    );
    expect(tituloDesfazer("Criança QA 1")).toBe(
      "Desfazer a conexão com a família da Criança QA 1?",
    );
    expect(TEXTOS_FAMILIA.desfazerErro).toBe(
      "Não conseguimos desfazer agora. A conexão continua ativa. Tente de novo.",
    );
  });
  it("arquivar diz a consequência", () => {
    expect(`${tituloArquivar("Criança QA 1")} ${TEXTOS_FICHA.arquivarDescricao}`).toBe(
      "Arquivar Criança QA 1? As sessões futuras serão canceladas. O histórico continua guardado.",
    );
  });
  it("arquivado informa as sessões canceladas", () => {
    expect(textoArquivado(0)).toBe("Paciente arquivado.");
    expect(textoArquivado(1)).toBe("Paciente arquivado. 1 sessão futura foi cancelada.");
    expect(textoArquivado(3)).toBe("Paciente arquivado. 3 sessões futuras foram canceladas.");
  });
  it("validade do convite em data e hora pt-BR", () => {
    expect(textoValidadeConvite("2026-12-04T15:00:00Z", "America/Sao_Paulo")).toBe(
      "Vale até 04/12/2026, às 12:00.",
    );
    expect(textoValidadeConvite("não é data")).toBe("");
  });
  it("só responsável legal com e-mail recebe convite", () => {
    const r = responsaveisConvidaveis([
      {
        id: "g1",
        nome: "Ana",
        parentesco: "mãe",
        email: "ana@x.com",
        responsavelLegal: true,
        responsavelFinanceiro: true,
      },
      {
        id: "g2",
        nome: "Bia",
        parentesco: "avó",
        email: "bia@x.com",
        responsavelLegal: false,
        responsavelFinanceiro: false,
      },
      {
        id: "g3",
        nome: "Caio",
        parentesco: "pai",
        email: null,
        responsavelLegal: true,
        responsavelFinanceiro: false,
      },
    ]);
    expect(r.map((x) => x.id)).toEqual(["g1"]);
  });
});

describe("sessões do paciente (T4)", () => {
  it("usa patient_id quando existe; senão, o nome sem acento", () => {
    const p = { id: "p1", nome: "Criança QA 1" };
    expect(ehDoPaciente({ patient_id: "p1", patient_name: "Outro" }, p)).toBe(true);
    expect(ehDoPaciente({ patient_id: "p2", patient_name: "Criança QA 1" }, p)).toBe(false);
    expect(ehDoPaciente({ patient_id: null, patient_name: "crianca qa 1" }, p)).toBe(true);
    expect(ehDoPaciente({ patient_name: "Criança QA 10" }, p)).toBe(false);
  });
});

describe("linha da lista (render)", () => {
  it("mostra nome, idade, especialidades, pagamento e família em texto", () => {
    const html = renderToStaticMarkup(
      createElement(PacienteLinhaConteudo, { paciente: lista[0], hoje: HOJE }),
    );
    expect(html).toContain("Criança QA 1");
    expect(html).toContain("6 anos · ABA, TO");
    expect(html).toContain("Plano de saúde");
    expect(html).toContain("Família conectada");
    expect(html).not.toMatch(/text-xs|9CA3AF|gray-400/);
  });
  it("sem dados do servidor, não inventa etiqueta", () => {
    const html = renderToStaticMarkup(
      createElement(PacienteLinhaConteudo, { paciente: { id: "x", nome: "Criança QA 2" } }),
    );
    expect(html).toContain("Criança QA 2");
    expect(html).not.toContain("Família");
  });
});

// ─── Gateway da fatia 1 (mapeamento A -> telas, sem rede) ───────────────────

const P1 = "22222222-2222-4222-8222-222222222222";
const G1 = "33333333-3333-4333-8333-333333333333";

const itemA: PatientListItem = {
  id: P1,
  fullName: "Criança QA 1",
  birthdate: "2020-05-03",
  payerType: "convenio",
  careStatus: "ativo",
  specialties: ["aba", "fono"],
  familyLink: "convite_pendente",
  nextSessionAt: null,
  archived: false,
};

const detalheA: PatientDetail = {
  ...itemA,
  clinicId: CLINICA,
  diagnosisText: "TEA",
  cid: "F84.0",
  school: "Escola QA",
  address: { endereco: "Rua QA, 1", bairro: "Centro" },
  guardians: [
    {
      id: G1,
      fullName: "Ana QA",
      relationship: "mãe",
      phone: "81999991234",
      email: "ana@exemplo.com",
      cpfMasked: "***.***.*91-00",
      isLegalGuardian: true,
      isFinancialGuardian: true,
      hasAppAccount: false,
    },
  ],
  careTeam: [],
  link: {
    state: "convite_pendente",
    inviteExpiresAt: "2026-12-04T15:00:00Z",
    inviteEmail: "ana@exemplo.com",
    connectedAt: null,
    connectedByName: null,
    revokedAt: null,
    revokedBySide: null,
    revokeReason: null,
  },
  source: "manual",
};

function fnsFalsas(parcial: Partial<FnsFatia1> = {}): FnsFatia1 {
  const nao = async () => {
    throw new Error("não chamada");
  };
  return {
    listar: nao,
    obter: nao,
    criar: nao,
    atualizar: nao,
    arquivar: nao,
    criarConvite: nao,
    cancelarConvite: nao,
    desfazerConexao: nao,
    ...parcial,
  };
}
const ok = <T>(data: T): Result<T> => ({ ok: true, data });

describe("gateway da fatia 1", () => {
  it("lista: aba vira `archived` e o item vira o resumo da tela", async () => {
    const listar = vi.fn(async () =>
      ok([itemA, { ...itemA, id: "p2", familyLink: "conectada" as const }]),
    );
    const g = criarGatewayFatia1(fnsFalsas({ listar }));
    expect(g.escritaDisponivel).toBe(true);
    const r = await g.listar({ clinicId: CLINICA, aba: "arquivados" });
    expect(listar).toHaveBeenCalledWith({ clinicId: CLINICA, archived: true });
    expect(r).toEqual({
      ok: true,
      pacientes: [
        {
          id: P1,
          nome: "Criança QA 1",
          nascimento: "2020-05-03",
          especialidades: ["aba", "fono"],
          formaPagamento: "convenio",
          familiaConectada: false,
          arquivado: false,
          situacao: "ativo",
        },
        expect.objectContaining({ id: "p2", familiaConectada: true }),
      ],
    });
    await g.listar({ clinicId: CLINICA, aba: "em_atendimento" });
    expect(listar).toHaveBeenLastCalledWith({ clinicId: CLINICA, archived: false });
  });

  it("ficha: responsáveis, CID, endereço e convite pendente (e-mail mascarado)", async () => {
    const obter = vi.fn(async () => ok(detalheA));
    const g = criarGatewayFatia1(fnsFalsas({ obter }));
    const r = await g.obter({ clinicId: CLINICA, pacienteId: P1 });
    expect(obter).toHaveBeenCalledWith({ clinicId: CLINICA, patientId: P1 });
    if (!r.ok) throw new Error("esperava ok");
    expect(r.paciente.cid).toBe("F84.0");
    expect(r.paciente.diagnostico).toBe("TEA");
    expect(r.paciente.endereco).toBe("Rua QA, 1, Centro");
    expect(r.paciente.responsaveis).toEqual([
      {
        id: G1,
        nome: "Ana QA",
        parentesco: "mãe",
        celular: "(81) 99999-1234",
        email: "ana@exemplo.com",
        cpfMascarado: "***.***.*91-00",
        responsavelLegal: true,
        responsavelFinanceiro: true,
      },
    ]);
    expect(r.paciente.conviteAtivo).toEqual({
      emailMascarado: "a***@exemplo.com",
      criadoEm: null,
      expiraEm: "2026-12-04T15:00:00Z",
    });
    expect(r.paciente.vinculo).toBeNull();
    // A tela nunca recebe "não sei" sobre a cobertura como "falta carteirinha".
    expect(r.paciente.cobertura).toBeUndefined();
  });

  it("ficha: conexão ativa e conexão desfeita", async () => {
    const conectada = {
      ...detalheA,
      familyLink: "conectada" as const,
      link: {
        ...detalheA.link!,
        state: "conectada" as const,
        inviteExpiresAt: null,
        inviteEmail: null,
        connectedAt: "2026-11-27T13:00:00Z",
        connectedByName: "Ana QA",
      },
    };
    let g = criarGatewayFatia1(fnsFalsas({ obter: async () => ok(conectada) }));
    let r = await g.obter({ clinicId: CLINICA, pacienteId: P1 });
    if (!r.ok) throw new Error("esperava ok");
    expect(r.paciente.familiaConectada).toBe(true);
    expect(r.paciente.conviteAtivo).toBeNull();
    expect(r.paciente.vinculo).toEqual({
      status: "ativo",
      desde: "2026-11-27T13:00:00Z",
      aceitoPor: "Ana QA",
    });
    const desfeita = {
      ...detalheA,
      familyLink: "desfeita" as const,
      link: {
        ...detalheA.link!,
        state: "desfeita" as const,
        inviteExpiresAt: null,
        inviteEmail: null,
        revokedAt: "2026-11-28T13:00:00Z",
        revokedBySide: "clinica" as const,
        revokeReason: "alta" as const,
      },
    };
    g = criarGatewayFatia1(fnsFalsas({ obter: async () => ok(desfeita) }));
    r = await g.obter({ clinicId: CLINICA, pacienteId: P1 });
    if (!r.ok) throw new Error("esperava ok");
    expect(r.paciente.vinculo).toMatchObject({
      status: "revogado",
      revogadoEm: "2026-11-28T13:00:00Z",
      revogadoPeloLado: "clinica",
      motivo: "alta",
    });
  });

  it("ficha: nao_encontrado e sem_acesso viram erros da tela com a mensagem do servidor", async () => {
    const g = criarGatewayFatia1(
      fnsFalsas({
        obter: async () => ({
          ok: false,
          error: "nao_encontrado",
          message: "Paciente não encontrado.",
        }),
      }),
    );
    expect(await g.obter({ clinicId: CLINICA, pacienteId: P1 })).toEqual({
      ok: false,
      erro: "nao_encontrado",
      codigo: "nao_encontrado",
      mensagem: "Paciente não encontrado.",
    });
    expect(paraFalha({ error: "sem_acesso", message: "Seu papel não permite." })).toEqual({
      ok: false,
      erro: "sem_permissao",
      codigo: "sem_acesso",
      mensagem: "Seu papel não permite.",
    });
  });

  it("criar: envia o PatientInput e devolve id e aviso de duplicidade", async () => {
    const criar = vi.fn(async () => ok({ patientId: P1, duplicateWarning: true }));
    const g = criarGatewayFatia1(fnsFalsas({ criar }));
    const entrada = patientInput.parse(paraPatientInput(formValido(), CLINICA));
    const r = await g.criar(entrada);
    expect(criar).toHaveBeenCalledWith(entrada);
    expect(r).toEqual({ ok: true, id: P1, duplicadoProvavel: true });
  });

  it("criar: recusa do servidor traz a mensagem; erro interno e exceção não mostram texto cru", async () => {
    let g = criarGatewayFatia1(
      fnsFalsas({
        criar: async () => ({
          ok: false,
          error: "dados_invalidos",
          message: "CID obrigatório para convênio ou liminar",
        }),
      }),
    );
    const entrada = patientInput.parse(paraPatientInput(formValido(), CLINICA));
    expect(await g.criar(entrada)).toMatchObject({
      ok: false,
      erro: "recusado",
      mensagem: "CID obrigatório para convênio ou liminar",
    });
    g = criarGatewayFatia1(
      fnsFalsas({
        criar: async () => ({ ok: false, error: "erro_interno", message: "qualquer coisa" }),
      }),
    );
    const interno = await g.criar(entrada);
    expect(interno.ok).toBe(false);
    expect(interno).not.toHaveProperty("mensagem");
    g = criarGatewayFatia1(
      fnsFalsas({
        criar: async () => {
          throw new Error('duplicate key value violates unique constraint "x"');
        },
      }),
    );
    expect(await g.criar(entrada)).toEqual({ ok: false, erro: "falha" });
  });

  it("arquivar: manda o motivo exigido pelo servidor e devolve as sessões canceladas", async () => {
    const arquivar = vi.fn(async () => ok({ cancelledFutureSessions: 2 }));
    const g = criarGatewayFatia1(fnsFalsas({ arquivar }));
    expect(await g.arquivar({ clinicId: CLINICA, pacienteId: P1 })).toEqual({
      ok: true,
      sessoesCanceladas: 2,
    });
    expect(arquivar).toHaveBeenCalledWith({
      clinicId: CLINICA,
      patientId: P1,
      reason: MOTIVO_ARQUIVAR_PADRAO,
    });
    expect(MOTIVO_ARQUIVAR_PADRAO.length).toBeGreaterThanOrEqual(3);
  });

  it("convite: guardianId vai ao servidor e o link sai em /convite-familia/<token>", async () => {
    const token = "A".repeat(43);
    const criarConvite = vi.fn(async () =>
      ok({
        url: `https://outro.host/conectar-clinica/${token}`,
        expiresAt: "2026-12-04T15:00:00Z",
        email: "ana@exemplo.com",
      }),
    );
    const g = criarGatewayFatia1(fnsFalsas({ criarConvite }), () => "https://app.teamo.test");
    const r = await g.criarConvite({ clinicId: CLINICA, pacienteId: P1, guardianId: G1 });
    expect(criarConvite).toHaveBeenCalledWith({
      clinicId: CLINICA,
      patientId: P1,
      guardianId: G1,
    });
    expect(r).toEqual({
      ok: true,
      link: `https://app.teamo.test/convite-familia/${token}`,
      email: "ana@exemplo.com",
      emailMascarado: "a***@exemplo.com",
      expiraEm: "2026-12-04T15:00:00Z",
    });
  });

  it("link do convite: aceita URL relativa e com barra no fim", () => {
    expect(linkDoConvite("/conectar-clinica/abc_DEF-123", "https://x.test/")).toBe(
      "https://x.test/convite-familia/abc_DEF-123",
    );
    expect(linkDoConvite("https://y.test/convite-familia/tok/?a=1", "https://x.test")).toBe(
      "https://x.test/convite-familia/tok",
    );
  });

  it("convite: recepção recusada pelo servidor mostra a mensagem dele", async () => {
    const g = criarGatewayFatia1(
      fnsFalsas({
        criarConvite: async () => ({
          ok: false,
          error: "sem_acesso",
          message: "Seu papel na clínica não permite esta ação.",
        }),
      }),
    );
    expect(await g.criarConvite({ clinicId: CLINICA, pacienteId: P1, guardianId: G1 })).toEqual({
      ok: false,
      erro: "sem_permissao",
      codigo: "sem_acesso",
      mensagem: "Seu papel na clínica não permite esta ação.",
    });
  });

  it("cancelar convite e desfazer conexão: entradas do contrato A", async () => {
    const cancelarConvite = vi.fn(async () => ok(undefined));
    const desfazerConexao = vi.fn(async () => ok(undefined));
    const g = criarGatewayFatia1(fnsFalsas({ cancelarConvite, desfazerConexao }));
    expect(await g.cancelarConvite({ clinicId: CLINICA, pacienteId: P1 })).toEqual({ ok: true });
    expect(cancelarConvite).toHaveBeenCalledWith({ clinicId: CLINICA, patientId: P1 });
    expect(
      await g.desfazerConexao({
        clinicId: CLINICA,
        pacienteId: P1,
        motivo: "outro",
        detalhe: "  mudou de cidade ",
      }),
    ).toEqual({ ok: true });
    expect(desfazerConexao).toHaveBeenCalledWith({
      clinicId: CLINICA,
      patientId: P1,
      reason: "outro",
      reasonText: "mudou de cidade",
    });
    await g.desfazerConexao({ clinicId: CLINICA, pacienteId: P1, motivo: "pedido_familia" });
    expect(desfazerConexao).toHaveBeenLastCalledWith({
      clinicId: CLINICA,
      patientId: P1,
      reason: "pedido_familia",
      reasonText: null,
    });
  });
});
