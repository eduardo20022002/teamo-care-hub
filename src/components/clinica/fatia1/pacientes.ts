// ─── Pacientes da clínica: regras puras e textos (doc 52: T2, T3, T4, T5, T12) ─
// Sem React e sem servidor: roda nos testes em Node. Textos são finais (DX-17).

import { isoDateInTimeZone, todayISODate } from "@/lib/date";
import type { PatientInput } from "@/types/fatia1";
import type { Especialidade, FormaPagamento } from "./glossario";
import type { MotivoDesfazer, PacienteResumo } from "./pacientes-contrato";

// ─── Textos fixos ─────────────────────────────────────────────────────────────

export const TEXTOS_LISTA = {
  titulo: "Pacientes",
  novo: "Novo paciente",
  busca: "Buscar por nome",
  vazio: "Nenhum paciente ainda. Cadastre o primeiro ou aprove uma família na fila.",
  verFila: "Ver fila",
  arquivadosVazio: "Nenhum paciente arquivado.",
  familiaConectada: "Família conectada",
  familiaNaoConectada: "Família não conectada",
  erroCarregar: "Não conseguimos carregar os pacientes. Tente de novo.",
} as const;

export function textoSemResultado(busca: string): string {
  return `Nenhum paciente com '${busca.trim()}'. Confira a grafia ou cadastre um novo.`;
}

export const TEXTOS_CADASTRO = {
  titulo: "Novo paciente",
  apoio:
    "Os campos marcados como obrigatórios bastam para agendar. O resto pode ser completado depois.",
  ajudaDiagnostico: "Escreva como consta no laudo ou o que está em investigação.",
  ajudaEmail: "Usamos para convidar a família a acompanhar pelo app. A família decide se aceita.",
  salvar: "Salvar paciente",
  cancelar: "Cancelar",
  adicionarResponsavel: "+ Adicionar outro responsável",
  erroSalvar: "Não conseguimos salvar. Nada foi alterado. Tente de novo.",
  ajudaCid: "Obrigatório para plano de saúde ou liminar. Está no laudo ou no pedido médico.",
  duplicadoSalvo:
    "Atenção: já existe outra criança com o mesmo nome e a mesma data de nascimento. Confira se não é o mesmo cadastro.",
  salvoPergunta: "Paciente salvo. Quer marcar as sessões agora?",
  marcarSessoes: "Marcar sessões",
  agoraNao: "Agora não",
  abrirExistente: "Abrir o cadastro existente",
  outraCrianca: "É outra criança, salvar",
} as const;

export const MAX_RESPONSAVEIS = 4;

export const TEXTOS_FICHA = {
  arquivar: "Arquivar paciente",
  arquivarConfirmar: "Arquivar",
  voltar: "Voltar",
  arquivarDescricao: "As sessões futuras serão canceladas. O histórico continua guardado.",
  arquivado: "Paciente arquivado.",
  faltaCarteirinha: "Falta a carteirinha para marcar sessões pelo plano",
  semEmail: "Cadastre o e-mail do responsável para convidar.",
  arquivarErro:
    "Não conseguimos arquivar agora. O paciente continua em atendimento. Tente de novo.",
} as const;

/** "Paciente arquivado. 2 sessões futuras foram canceladas." */
export function textoArquivado(sessoesCanceladas: number): string {
  if (sessoesCanceladas <= 0) return TEXTOS_FICHA.arquivado;
  const s =
    sessoesCanceladas === 1
      ? "1 sessão futura foi cancelada."
      : `${sessoesCanceladas} sessões futuras foram canceladas.`;
  return `${TEXTOS_FICHA.arquivado} ${s}`;
}

export function tituloArquivar(nome: string): string {
  return `Arquivar ${nome}?`;
}

// Aba "Família e acesso" (T4) e desfazer (T12, lado da clínica).
export const TEXTOS_FAMILIA = {
  semVinculo: "A família ainda não acompanha pelo app.",
  convidar: "Convidar família para o app",
  copiarLinkConvite: "Copiar link do convite",
  cancelarConvite: "Cancelar convite",
  conviteCancelado: "Convite cancelado.",
  cancelarErro: "Não conseguimos cancelar o convite. Ele continua valendo. Tente de novo.",
  oQueAFamiliaVe: "O que a família vê",
  itensQueAFamiliaVe: [
    "As sessões marcadas e o que aconteceu",
    "Avisos da clínica",
    "Confirmar presença ou avisar falta",
  ],
  desfazer: "Desfazer conexão",
  desfazerTexto:
    "A família deixa de ver as sessões no app. O paciente e o histórico continuam na clínica.",
  motivo: "Motivo",
  motivoErro: "Escolha o motivo.",
  detalhe: "Conte o motivo",
  detalheErro: "Conte o motivo em poucas palavras.",
  desfazerErro: "Não conseguimos desfazer agora. A conexão continua ativa. Tente de novo.",
  desfeita: "Conexão desfeita. A família foi avisada.",
  linkSoNaCriacao:
    "Por segurança, o link só aparece na hora em que o convite é criado. Para mandar de novo, crie um novo convite.",
} as const;

export const MOTIVOS_DESFAZER: readonly { valor: MotivoDesfazer; rotulo: string }[] = [
  { valor: "alta", rotulo: "Alta" },
  { valor: "mudou_de_clinica", rotulo: "Mudou de clínica" },
  { valor: "pedido_familia", rotulo: "Pedido da família" },
  { valor: "outro", rotulo: "Outro" },
];

export function tituloDesfazer(nomeCrianca: string): string {
  return `Desfazer a conexão com a família da ${nomeCrianca}?`;
}

export function textoConviteEnviado(
  emailMascarado: string,
  criadoEm: string | null | undefined,
  expiraEm: string,
): string {
  const em = criadoEm ? ` em ${diaMes(criadoEm)}` : "";
  return `Convite enviado para ${emailMascarado}${em}. Vale até ${diaMes(expiraEm)}.`;
}

export function textoConectada(desde: string, aceitoPor: string | null | undefined): string {
  const por = aceitoPor?.trim() ? ` por ${aceitoPor.trim()}` : "";
  return `Família conectada desde ${diaMes(desde)}${por}.`;
}

export function textoDesfeita(
  revogadoEm: string,
  revogadoPor: string | null | undefined,
  lado?: "familia" | "clinica" | null,
): string {
  const por = revogadoPor?.trim()
    ? ` por ${revogadoPor.trim()}`
    : lado === "familia"
      ? " pela família"
      : lado === "clinica"
        ? " pela clínica"
        : "";
  return `Conexão desfeita${por} em ${diaMes(revogadoEm)}.`;
}

// Convite (T5).
export const TEXTOS_CONVITE = {
  campoResponsavel: "Quem recebe o convite",
  semLegalComEmail:
    "Para convidar, cadastre o e-mail de um responsável legal. Só o responsável legal pode aceitar.",
  link: "Link do convite",
  mensagemSugerida: "Mensagem sugerida para enviar",
  copiarMensagem: "Copiar mensagem",
  apoio:
    "A família vai ver as sessões no celular e poder confirmar presença. Ela decide se aceita.",
  criar: "Criar convite",
  cancelar: "Cancelar",
  copiarLink: "Copiar link",
  fechar: "Fechar",
  criarNovo: "Criar um novo (o anterior deixa de valer)",
  linkCopiado: "Link copiado.",
  naoCopiou: "Não conseguimos copiar. Selecione o texto e copie com o dedo ou o mouse.",
  erro: "Não conseguimos criar o convite. Nada foi alterado. Tente de novo.",
} as const;

/**
 * "Vale até 04/12/2026, às 15:00." Data e hora no fuso de quem usa a tela
 * (`fuso` só para teste).
 */
export function textoValidadeConvite(expiraEm: string, fuso?: string): string {
  const d = new Date(expiraEm);
  if (Number.isNaN(d.getTime())) return "";
  const opcoes = fuso ? { timeZone: fuso } : {};
  const data = d.toLocaleDateString("pt-BR", {
    ...opcoes,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  const hora = d.toLocaleTimeString("pt-BR", { ...opcoes, hour: "2-digit", minute: "2-digit" });
  return `Vale até ${data}, às ${hora}.`;
}

export function tituloConvite(nomeCrianca: string): string {
  return `Convidar a família da ${nomeCrianca}`;
}

export function textoConviteCriado(emailMascarado: string): string {
  return `Convite criado. Envie o link para a família pelo WhatsApp ou outro canal. Ele vale por 7 dias e só funciona com o e-mail ${emailMascarado}.`;
}

export function textoConviteAtivo(expiraEm: string): string {
  return `Já existe um convite válido até ${diaMes(expiraEm)}.`;
}

/** Texto para colar no WhatsApp: sem nome da criança e sem dado clínico (T5). */
export function textoWhatsApp(nomeClinica: string, link: string): string {
  return `Olá. A ${nomeClinica.trim()} convidou você para acompanhar as sessões pelo app TEAmo. Para ver e aceitar: ${link}`;
}

// ─── Datas ────────────────────────────────────────────────────────────────────

const DATA_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function partesData(iso: string): { a: number; m: number; d: number } | null {
  const r = DATA_RE.exec(iso);
  if (!r) return null;
  const a = Number(r[1]);
  const m = Number(r[2]);
  const d = Number(r[3]);
  // Data real (rejeita 31/02).
  const t = new Date(Date.UTC(a, m - 1, d));
  if (t.getUTCFullYear() !== a || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) return null;
  return { a, m, d };
}

/** "2020-05-03" -> "03/05/2020". */
export function dataBR(iso: string): string {
  const p = partesData(iso);
  if (!p) return iso;
  return `${String(p.d).padStart(2, "0")}/${String(p.m).padStart(2, "0")}/${p.a}`;
}

/** Instante ou data -> "27/11", no fuso de São Paulo. */
export function diaMes(instanteOuData: string): string {
  const iso = isoDateInTimeZone(instanteOuData);
  const p = partesData(iso);
  if (!p) return instanteOuData;
  return `${String(p.d).padStart(2, "0")}/${String(p.m).padStart(2, "0")}`;
}

/**
 * Idade em texto: "4 anos", "1 ano e 3 meses", "8 meses", "Menos de 1 mês".
 * Até 3 anos mostra os meses também. null = data inválida ou no futuro.
 */
export function idadeTexto(
  nascimento: string | null | undefined,
  hoje: string = todayISODate(),
): string | null {
  if (!nascimento) return null;
  const n = partesData(nascimento);
  const h = partesData(hoje);
  if (!n || !h || nascimento > hoje) return null;
  let meses = (h.a - n.a) * 12 + (h.m - n.m);
  if (h.d < n.d) meses -= 1;
  const anos = Math.floor(meses / 12);
  const resto = meses % 12;
  const txtMeses = (x: number) => (x === 1 ? "1 mês" : `${x} meses`);
  const txtAnos = (x: number) => (x === 1 ? "1 ano" : `${x} anos`);
  if (anos === 0) return meses === 0 ? "Menos de 1 mês" : txtMeses(meses);
  if (anos < 3 && resto > 0) return `${txtAnos(anos)} e ${txtMeses(resto)}`;
  return txtAnos(anos);
}

// ─── Busca e filtros (T2) ─────────────────────────────────────────────────────

/** Sem acento, sem diferença de maiúscula e com espaços simples. */
export function normalizarTexto(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

export type FiltrosPacientes = {
  busca?: string;
  especialidade?: Especialidade | null;
  soFamiliaNaoConectada?: boolean;
};

export function filtrarPacientes<T extends PacienteResumo>(
  lista: readonly T[],
  f: FiltrosPacientes,
): T[] {
  const termo = normalizarTexto(f.busca ?? "");
  return lista.filter((p) => {
    if (termo && !normalizarTexto(p.nome).includes(termo)) return false;
    if (f.especialidade && !(p.especialidades ?? []).includes(f.especialidade)) return false;
    // Só filtra quando o dado existe: "não sei" não vira "não conectada".
    if (f.soFamiliaNaoConectada && p.familiaConectada !== false) return false;
    return true;
  });
}

/** Sessão é deste paciente? patient_id quando existe; senão, o nome normalizado. */
export function ehDoPaciente(
  s: { patient_id?: string | null; patient_name?: string | null },
  p: { id: string; nome: string },
): boolean {
  if (s.patient_id) return s.patient_id === p.id;
  return !!s.patient_name && normalizarTexto(s.patient_name) === normalizarTexto(p.nome);
}

/** Etiqueta de família, ou null quando o servidor não informou. */
export function etiquetaFamilia(p: Pick<PacienteResumo, "familiaConectada">): string | null {
  if (p.familiaConectada === true) return TEXTOS_LISTA.familiaConectada;
  if (p.familiaConectada === false) return TEXTOS_LISTA.familiaNaoConectada;
  return null;
}

// ─── Máscaras ─────────────────────────────────────────────────────────────────

export function soDigitos(s: string): string {
  return s.replace(/\D/g, "");
}

/** CPF depois de salvo: "***.***.***-12". null se não tiver 11 números. */
export function mascararCpf(cpf: string | null | undefined): string | null {
  const d = soDigitos(cpf ?? "");
  if (d.length !== 11) return null;
  return `***.***.***-${d.slice(9)}`;
}

/** "ana@exemplo.com" -> "a***@exemplo.com". */
export function mascararEmail(email: string | null | undefined): string {
  const e = (email ?? "").trim().toLowerCase();
  const arroba = e.indexOf("@");
  if (arroba < 1) return "***";
  return `${e[0]}***${e.slice(arroba)}`;
}

/** Celular em formato de leitura: "(81) 90000-0000". Não impede colar. */
export function formatarCelular(valor: string): string {
  let d = soDigitos(valor);
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) d = d.slice(2);
  d = d.slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : "";
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

// ─── Validação ────────────────────────────────────────────────────────────────

export const MSG = {
  nome: "Escreva o nome da criança.",
  nascimentoVazio: "Escreva a data de nascimento.",
  nascimentoInvalido: "Escreva uma data válida, como 03/05/2020.",
  nascimentoFuturo: "A data de nascimento não pode ser depois de hoje.",
  nomeCurto: "Escreva o nome completo da criança.",
  diagnostico: "Escreva o diagnóstico ou a hipótese.",
  diagnosticoCurto: "Escreva pelo menos 2 letras no diagnóstico ou hipótese.",
  diagnosticoLongo: "Use até 500 letras.",
  cid: "Escreva o CID, como F84.0. Ele é obrigatório para plano de saúde ou liminar.",
  cidInvalido: "Confira o CID. Use letras, números e ponto, como F84.0.",
  especialidades: "Marque pelo menos uma especialidade.",
  responsavelNome: "Escreva o nome do responsável.",
  parentesco: "Escreva o parentesco, como mãe, pai ou avó.",
  celular: "Escreva o celular com DDD, como (81) 90000-0000.",
  email: "Escreva um e-mail válido, como nome@exemplo.com.",
  responsavelLegal: "Marque pelo menos um responsável legal.",
  formaPagamento: "Escolha como a família paga.",
  cpf: "Escreva os 11 números do CPF.",
  cpfInvalido: "Confira o CPF. Os números não batem.",
  revisar: "Confira os dados do cadastro.",
} as const;

/** "Use até 160 letras." */
export function textoLongo(max: number): string {
  return `Use até ${max} letras.`;
}

/** null = celular válido (com DDD, 11 números, começando com 9). */
export function validarCelular(valor: string): string | null {
  let d = soDigitos(valor);
  if ((d.length === 12 || d.length === 13) && d.startsWith("55")) d = d.slice(2);
  if (d.length !== 11) return MSG.celular;
  if (!/^[1-9][1-9]9\d{8}$/.test(d)) return MSG.celular;
  return null;
}

export function validarEmail(valor: string): string | null {
  const e = valor.trim();
  if (!e) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 255 ? null : MSG.email;
}

export function validarNascimento(valor: string, hoje: string = todayISODate()): string | null {
  if (!valor.trim()) return MSG.nascimentoVazio;
  if (!partesData(valor) || valor < "1900-01-01") return MSG.nascimentoInvalido;
  if (valor > hoje) return MSG.nascimentoFuturo;
  return null;
}

export function cpfValido(valor: string): boolean {
  const d = soDigitos(valor);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  const dv = (base: string, peso: number) => {
    let soma = 0;
    for (let i = 0; i < base.length; i++) soma += Number(base[i]) * (peso - i);
    const r = (soma * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return dv(d.slice(0, 9), 10) === Number(d[9]) && dv(d.slice(0, 10), 11) === Number(d[10]);
}

export type FormResponsavel = {
  nome: string;
  parentesco: string;
  celular: string;
  email: string;
  legal: boolean;
  financeiro: boolean;
};

export type FormPaciente = {
  nome: string;
  nascimento: string;
  diagnostico: string;
  especialidades: Especialidade[];
  responsaveis: FormResponsavel[];
  formaPagamento: FormaPagamento | "";
  /** Só para plano de saúde, liminar ou misto (patientInput exige fora do particular). */
  cid: string;
  cpf: string;
  escola: string;
  endereco: string;
  contatoEmergencia: string;
  observacoes: string;
};

export function responsavelVazio(primeiro: boolean): FormResponsavel {
  return {
    nome: "",
    parentesco: "",
    celular: "",
    email: "",
    legal: primeiro,
    financeiro: primeiro,
  };
}

export function formularioVazio(): FormPaciente {
  return {
    nome: "",
    nascimento: "",
    diagnostico: "",
    especialidades: [],
    responsaveis: [responsavelVazio(true)],
    formaPagamento: "",
    cid: "",
    cpf: "",
    escola: "",
    endereco: "",
    contatoEmergencia: "",
    observacoes: "",
  };
}

/** Fora do particular, o servidor exige o CID (patientInput, src/types/fatia1.ts). */
export function pedeCid(f: FormaPagamento | ""): boolean {
  return f === "convenio" || f === "liminar" || f === "misto";
}

/** Mesmo formato do patientInput: "F84.0", "F840". */
export const CID_RE = /^[A-Z0-9][A-Z0-9.]{1,9}$/;

/** Particular (ou misto) com recibo pode ter o CPF da criança (T3). */
export function pedeCpf(f: FormaPagamento | ""): boolean {
  return f === "particular" || f === "misto";
}

/** id do elemento de cada campo; o mesmo usado pelo foco no primeiro erro. */
export function idDoCampo(chave: string): string {
  return `paciente-${chave.replace(/\./g, "-")}`;
}

/** Limites do patientInput (src/types/fatia1.ts), para a tela avisar antes. */
export const LIMITES = {
  nome: 160,
  diagnostico: 500,
  responsavelNome: 160,
  parentesco: 40,
  escola: 160,
  contatoEmergencia: 200,
  observacoes: 1000,
} as const;

/** Responsáveis que vão ao servidor, com o índice que têm na tela. */
export function responsaveisEnviados(f: FormPaciente): { r: FormResponsavel; i: number }[] {
  return f.responsaveis.map((r, i) => ({ r, i })).filter(({ r, i }) => i === 0 || !!r.nome.trim());
}

/**
 * Erros do cadastro, campo -> mensagem, na ordem visual da página
 * (a tela foca a primeira chave). Objeto vazio = pode salvar.
 */
export function validarFormPaciente(
  f: FormPaciente,
  hoje: string = todayISODate(),
): Record<string, string> {
  const e: Record<string, string> = {};
  const nome = f.nome.trim();
  if (!nome) e.nome = MSG.nome;
  else if (nome.length < 2) e.nome = MSG.nomeCurto;
  else if (nome.length > LIMITES.nome) e.nome = textoLongo(LIMITES.nome);
  const nasc = validarNascimento(f.nascimento, hoje);
  if (nasc) e.nascimento = nasc;
  const diag = f.diagnostico.trim();
  if (!diag) e.diagnostico = MSG.diagnostico;
  else if (diag.length < 2) e.diagnostico = MSG.diagnosticoCurto;
  else if (diag.length > LIMITES.diagnostico) e.diagnostico = MSG.diagnosticoLongo;
  if (f.especialidades.length === 0) e.especialidades = MSG.especialidades;

  f.responsaveis.forEach((r, i) => {
    const primeiro = i === 0;
    const algumDado = !!(
      r.nome.trim() ||
      r.parentesco.trim() ||
      r.celular.trim() ||
      r.email.trim()
    );
    if (!primeiro && !algumDado) return; // responsável extra em branco é ignorado
    const rn = r.nome.trim();
    if (rn.length < 2) e[`responsaveis.${i}.nome`] = MSG.responsavelNome;
    else if (rn.length > LIMITES.responsavelNome)
      e[`responsaveis.${i}.nome`] = textoLongo(LIMITES.responsavelNome);
    const rp = r.parentesco.trim();
    if (rp.length < 2) e[`responsaveis.${i}.parentesco`] = MSG.parentesco;
    else if (rp.length > LIMITES.parentesco)
      e[`responsaveis.${i}.parentesco`] = textoLongo(LIMITES.parentesco);
    if (primeiro || r.celular.trim()) {
      const cel = validarCelular(r.celular);
      if (cel) e[`responsaveis.${i}.celular`] = cel;
    }
    const em = validarEmail(r.email);
    if (em) e[`responsaveis.${i}.email`] = em;
  });
  if (!f.responsaveis.some((r) => r.legal && r.nome.trim()))
    e["responsaveis.0.legal"] = MSG.responsavelLegal;

  if (!f.formaPagamento) e.formaPagamento = MSG.formaPagamento;
  if (pedeCid(f.formaPagamento)) {
    const cid = f.cid.trim().toUpperCase();
    if (!cid) e.cid = MSG.cid;
    else if (!CID_RE.test(cid)) e.cid = MSG.cidInvalido;
  }
  if (pedeCpf(f.formaPagamento) && f.cpf.trim()) {
    const d = soDigitos(f.cpf);
    if (d.length !== 11) e.cpf = MSG.cpf;
    else if (!cpfValido(d)) e.cpf = MSG.cpfInvalido;
  }
  if (f.escola.trim().length > LIMITES.escola) e.escola = textoLongo(LIMITES.escola);
  if (f.contatoEmergencia.trim().length > LIMITES.contatoEmergencia)
    e.contatoEmergencia = textoLongo(LIMITES.contatoEmergencia);
  if (f.observacoes.trim().length > LIMITES.observacoes)
    e.observacoes = textoLongo(LIMITES.observacoes);
  return e;
}

/**
 * Formulário -> PatientInput (contrato A). Responsáveis extras em branco saem.
 * A tela valida o resultado com `patientInput.safeParse` antes de enviar.
 */
export function paraPatientInput(f: FormPaciente, clinicId: string): PatientInput {
  const opcional = (s: string) => (s.trim() ? s.trim() : null);
  const endereco = opcional(f.endereco);
  return {
    clinicId,
    fullName: f.nome.trim(),
    birthdate: f.nascimento,
    payerType: f.formaPagamento as FormaPagamento,
    diagnosisText: f.diagnostico.trim(),
    cid: pedeCid(f.formaPagamento) ? (opcional(f.cid)?.toUpperCase() ?? null) : null,
    specialties: [...new Set(f.especialidades)],
    careStatus: "ativo",
    childCpf: pedeCpf(f.formaPagamento) && f.cpf.trim() ? soDigitos(f.cpf) : null,
    address: endereco ? { endereco } : null,
    school: opcional(f.escola),
    emergencyContact: opcional(f.contatoEmergencia),
    routineNotes: opcional(f.observacoes),
    guardians: responsaveisEnviados(f).map(({ r }) => ({
      fullName: r.nome.trim(),
      relationship: r.parentesco.trim(),
      phone: soDigitos(r.celular).replace(/^55(?=\d{11}$)/, "") || null,
      email: opcional(r.email)?.toLowerCase() ?? null,
      cpf: null,
      isLegalGuardian: r.legal,
      isFinancialGuardian: r.financeiro,
    })),
    queueEntryId: null,
  };
}

/** Problema do zod, só o que a tela usa (zod 4: `issues`). */
export type ProblemaZod = {
  path: readonly PropertyKey[];
  code: string;
  maximum?: unknown;
};

const CAMPO_DO_PACIENTE: Record<string, string> = {
  fullName: "nome",
  birthdate: "nascimento",
  diagnosisText: "diagnostico",
  specialties: "especialidades",
  payerType: "formaPagamento",
  cid: "cid",
  childCpf: "cpf",
  school: "escola",
  address: "endereco",
  emergencyContact: "contatoEmergencia",
  routineNotes: "observacoes",
};
const CAMPO_DO_RESPONSAVEL: Record<string, string> = {
  fullName: "nome",
  relationship: "parentesco",
  phone: "celular",
  email: "email",
  isLegalGuardian: "legal",
  isFinancialGuardian: "financeiro",
};
const MSG_DO_CAMPO: Record<string, string> = {
  nome: MSG.nomeCurto,
  nascimento: MSG.nascimentoInvalido,
  diagnostico: MSG.diagnosticoCurto,
  especialidades: MSG.especialidades,
  formaPagamento: MSG.formaPagamento,
  cid: MSG.cidInvalido,
  cpf: MSG.cpf,
  "resp.nome": MSG.responsavelNome,
  "resp.parentesco": MSG.parentesco,
  "resp.celular": MSG.celular,
  "resp.email": MSG.email,
};

/**
 * Erros do `patientInput.safeParse` -> campo da tela -> mensagem em PT-BR.
 * O que não tem campo vai para a chave "geral".
 */
export function errosDoPatientInput(
  problemas: readonly ProblemaZod[],
  f: FormPaciente,
): Record<string, string> {
  const enviados = responsaveisEnviados(f);
  const e: Record<string, string> = {};
  for (const p of problemas) {
    const [raiz, indice, sub] = p.path;
    let chave: string | undefined;
    let base: string | undefined;
    if (raiz === "guardians" && typeof indice === "number" && typeof sub === "string") {
      const campo = CAMPO_DO_RESPONSAVEL[sub];
      const i = enviados[indice]?.i ?? indice;
      if (campo) {
        chave = `responsaveis.${i}.${campo}`;
        base = `resp.${campo}`;
      }
    } else if (raiz === "guardians") {
      chave = "responsaveis.0.legal";
      base = "legal";
    } else if (typeof raiz === "string" && CAMPO_DO_PACIENTE[raiz]) {
      chave = CAMPO_DO_PACIENTE[raiz];
      base = chave;
    }
    let msg: string;
    if (p.code === "too_big" && typeof p.maximum === "number") msg = textoLongo(p.maximum);
    else if (base === "legal") msg = MSG.responsavelLegal;
    else if (base === "cid" && !f.cid.trim()) msg = MSG.cid;
    else msg = (base && MSG_DO_CAMPO[base]) || MSG.revisar;
    const k = chave ?? "geral";
    if (!e[k]) e[k] = msg;
  }
  return e;
}

// ─── Duplicidade (T3) ─────────────────────────────────────────────────────────

/** "Já existe Criança QA 1, nascida em 03/05/2020. É a mesma criança?" */
export function textoDuplicado(nome: string, nascimento: string): string {
  return `Já existe ${nome}, nascida em ${dataBR(nascimento)}. É a mesma criança?`;
}

/** Mesmo nome (sem acento/maiúscula) e mesmo nascimento, quando a lista informa a data. */
export function acharDuplicado<T extends PacienteResumo>(
  lista: readonly T[],
  nome: string,
  nascimento: string,
): T | null {
  const alvo = normalizarTexto(nome);
  if (!alvo || !nascimento) return null;
  return lista.find((p) => p.nascimento === nascimento && normalizarTexto(p.nome) === alvo) ?? null;
}
