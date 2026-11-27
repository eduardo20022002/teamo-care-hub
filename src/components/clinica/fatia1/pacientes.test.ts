import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AVISO_INDISPONIVEL,
  MSG,
  TEXTOS_FAMILIA,
  TEXTOS_FICHA,
  acharDuplicado,
  cpfValido,
  dataBR,
  diaMes,
  ehDoPaciente,
  etiquetaFamilia,
  filtrarPacientes,
  formatarCelular,
  formularioVazio,
  idadeTexto,
  mascararCpf,
  mascararEmail,
  normalizarTexto,
  paraNovoPaciente,
  textoConectada,
  textoConviteAtivo,
  textoConviteCriado,
  textoConviteEnviado,
  textoDesfeita,
  textoDuplicado,
  textoSemResultado,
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

const HOJE = "2026-11-27";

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
  it("plano sem carteirinha salva (UX52-T3-02)", () => {
    const f = { ...formValido(), formaPagamento: "convenio" as const, plano: "Plano QA" };
    expect(validarFormPaciente(f, HOJE)).toEqual({});
    expect(paraNovoPaciente(f, "c1").cobertura).toEqual({
      plano: "Plano QA",
      numeroCarteirinha: null,
      validadeCarteirinha: null,
    });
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
    expect(paraNovoPaciente(f, "c1").responsaveis).toHaveLength(1);
    f.responsaveis[1].nome = "Bia QA";
    expect(validarFormPaciente(f, HOJE)["responsaveis.1.parentesco"]).toBe(MSG.parentesco);
  });
  it("CPF da criança, quando preenchido, precisa ser válido", () => {
    const f = { ...formValido(), cpf: "123" };
    expect(validarFormPaciente(f, HOJE).cpf).toBe(MSG.cpf);
    const ok = { ...formValido(), cpf: "529.982.247-25" };
    expect(paraNovoPaciente(ok, "c1").cpfCrianca).toBe("52998224725");
  });
  it("entrada do servidor sai limpa", () => {
    const n = paraNovoPaciente(formValido(), "c1", true);
    expect(n.responsaveis[0].celular).toBe("81999991234");
    expect(n.ignorarDuplicado).toBe(true);
    expect(n.escola).toBeNull();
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
  it("aviso de ação indisponível", () => {
    expect(AVISO_INDISPONIVEL).toBe(
      "Esta ação fica disponível com a atualização do servidor desta etapa.",
    );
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
