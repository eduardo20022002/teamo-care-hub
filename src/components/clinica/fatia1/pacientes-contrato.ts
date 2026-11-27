// ─── Contrato das telas de Pacientes (doc 52: T2, T3, T4, T5 e T12 da clínica) ─
//
// PROVISÓRIO. O contrato oficial é da parte A (backend):
//   - tipos em `src/types/fatia1.ts`;
//   - ServerFns em `src/lib/clinic-patients.functions.ts` e
//     `src/lib/clinic-family-link.functions.ts`.
// Quando esses arquivos chegarem:
//   1. troque os tipos deste arquivo por re-exports de `@/types/fatia1`
//      (mantendo os nomes abaixo, ou ajustando as telas num único lugar);
//   2. implemente `PacientesGateway` em `pacientes-gateway.ts` chamando as
//      ServerFns da parte A (o "gateway atual" deixa de ser o padrão).
// As telas só conhecem este contrato; nenhuma delas chama ServerFn direto.
//
// Nomes de coluna de referência: migração R3-51
// `20261127100100_r3_patients_guardians_links.sql` (patient_profiles,
// patient_guardians, patient_link_invites, patient_child_links) e
// `20261127100300_r3_insurance_coverage_authorizations.sql` (patient_coverages).

import type { Especialidade, FormaPagamento } from "./glossario";

/** patient_profiles.care_status */
export type SituacaoAtendimento = "em_avaliacao" | "ativo" | "pausado" | "alta";
/** patient_profiles.source */
export type OrigemPaciente = "fila" | "manual" | "importacao";
/** Abas de dados da lista (a aba "Fila de espera" usa a tela da fila). */
export type AbaListaPacientes = "em_atendimento" | "arquivados";

/**
 * Linha da lista (T2). Campos opcionais = o servidor atual ainda não informa;
 * a tela esconde o que não sabe (nunca inventa "Família não conectada").
 */
export type PacienteResumo = {
  id: string; // patient_profiles.id
  nome: string; // child_full_name
  nascimento?: string | null; // child_birthdate (YYYY-MM-DD)
  especialidades?: Especialidade[]; // specialties
  formaPagamento?: FormaPagamento | null; // payer_type
  familiaConectada?: boolean; // existe patient_child_links com status 'ativo'
  arquivado?: boolean; // archived_at IS NOT NULL
  situacao?: SituacaoAtendimento; // care_status
};

/** patient_guardians (o CPF nunca vem inteiro para a tela). */
export type Responsavel = {
  id: string;
  nome: string; // full_name
  parentesco: string; // relationship
  celular?: string | null; // phone
  email?: string | null; // email
  cpfMascarado?: string | null; // cpf mascarado no servidor; ausente para terapeuta
  responsavelLegal: boolean; // is_legal_guardian
  responsavelFinanceiro: boolean; // is_financial_guardian
};

/** patient_coverages (cobertura principal). */
export type CoberturaPaciente = {
  tipo: "convenio" | "liminar"; // kind
  plano: string; // insurer_name
  numeroCarteirinha?: string | null; // card_number
  validadeCarteirinha?: string | null; // card_valid_until (YYYY-MM-DD)
};

/** patient_link_invites (o token fica só no servidor, como sha256). */
export type ConviteFamilia = {
  id: string;
  emailMascarado: string; // a partir de email_normalized
  criadoEm?: string | null; // created_at (timestamptz)
  expiraEm: string; // expires_at (timestamptz), no máximo 7 dias
  /** Só existe logo depois de criar: o servidor não guarda o link em claro. */
  link?: string;
};

/** patient_child_links (o vínculo ativo ou, se não houver, o último desfeito). */
export type VinculoFamilia = {
  id: string;
  status: "ativo" | "revogado";
  desde: string; // created_at
  aceitoPor: string | null; // nome de accepted_by_user_id
  revogadoEm?: string | null; // revoked_at
  revogadoPor?: string | null; // nome de revoked_by
  revogadoPeloLado?: "familia" | "clinica" | null; // revoked_by_side
  motivo?: string | null; // revoke_reason
};

export type PacienteFicha = PacienteResumo & {
  clinicId?: string;
  diagnostico?: string | null; // diagnosis_text
  origem?: OrigemPaciente; // source
  arquivadoEm?: string | null; // archived_at
  /** child_cpf mascarado ("***.***.***-12"). O servidor omite para terapeuta. */
  cpfMascarado?: string | null;
  responsaveis?: Responsavel[];
  cobertura?: CoberturaPaciente | null;
  escola?: string | null; // school_info
  endereco?: string | null; // address
  contatoEmergencia?: string | null; // emergency_contacts
  observacoesRotina?: string | null; // family_routine
  conviteAtivo?: ConviteFamilia | null; // used_at, revoked_at nulos e expires_at > now()
  vinculo?: VinculoFamilia | null;
};

export type NovoResponsavel = {
  nome: string;
  parentesco: string;
  celular: string; // só dígitos, com DDD
  email: string | null;
  responsavelLegal: boolean;
  responsavelFinanceiro: boolean;
};

/** Entrada do cadastro (T3). source = 'manual'; sem entrada na fila. */
export type NovoPaciente = {
  clinicId: string;
  nome: string;
  nascimento: string; // YYYY-MM-DD
  diagnostico: string;
  especialidades: Especialidade[];
  responsaveis: NovoResponsavel[]; // 1 a 4
  formaPagamento: FormaPagamento;
  cobertura?: {
    plano: string;
    numeroCarteirinha: string | null;
    validadeCarteirinha: string | null;
  } | null;
  cpfCrianca?: string | null; // só dígitos
  escola?: string | null;
  endereco?: string | null;
  contatoEmergencia?: string | null;
  observacoesRotina?: string | null;
  /** true depois de "É outra criança, salvar". */
  ignorarDuplicado?: boolean;
};

export type MotivoDesfazer = "alta" | "mudou_de_clinica" | "pedido_da_familia" | "outro";

/** "indisponivel" = o servidor desta etapa ainda não tem a ação. */
export type ErroGateway = "indisponivel" | "sem_permissao" | "nao_encontrado" | "falha";

export type Falha = { ok: false; erro: ErroGateway };

export type ResultadoLista = { ok: true; pacientes: PacienteResumo[] } | Falha;
export type ResultadoFicha = { ok: true; paciente: PacienteFicha } | Falha;
export type ResultadoCriar =
  | { ok: true; id: string }
  | {
      ok: false;
      erro: ErroGateway | "duplicado";
      duplicado?: { id: string; nome: string; nascimento: string };
    };
export type ResultadoSimples = { ok: true } | Falha;
export type ResultadoConvite =
  | { ok: true; id: string; link: string; emailMascarado: string; expiraEm: string }
  | { ok: false; erro: ErroGateway | "convite_ativo"; conviteAtivo?: ConviteFamilia };

export interface PacientesGateway {
  /** false enquanto as escritas não existem no servidor (o gateway atual). */
  readonly escritaDisponivel: boolean;
  listar(args: {
    clinicId: string;
    busca?: string;
    aba: AbaListaPacientes;
  }): Promise<ResultadoLista>;
  obter(args: { clinicId: string; pacienteId: string }): Promise<ResultadoFicha>;
  criar(input: NovoPaciente): Promise<ResultadoCriar>;
  arquivar(args: { clinicId: string; pacienteId: string }): Promise<ResultadoSimples>;
  /** substituirAtivo=false e já existe convite válido -> erro "convite_ativo". */
  criarConvite(args: {
    clinicId: string;
    pacienteId: string;
    email: string;
    guardianId?: string | null;
    substituirAtivo: boolean;
  }): Promise<ResultadoConvite>;
  cancelarConvite(args: {
    clinicId: string;
    pacienteId: string;
    conviteId: string;
  }): Promise<ResultadoSimples>;
  desfazerConexao(args: {
    clinicId: string;
    pacienteId: string;
    motivo: MotivoDesfazer;
    detalhe?: string | null;
  }): Promise<ResultadoSimples>;
}
