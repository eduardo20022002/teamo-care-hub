// ─── Contrato das telas de Pacientes (doc 52: T2, T3, T4, T5 e T12 da clínica) ─
//
// As telas só conhecem este contrato (tipos em português); nenhuma delas chama
// ServerFn direto. O contrato oficial é o da parte A:
//   - tipos em `src/types/fatia1.ts` (PatientInput, PatientListItem,
//     PatientDetail, GuardianView, FamilyLinkView, CreatedLinkInvite, Result);
//   - ServerFns em `src/lib/clinic-patients.functions.ts` e
//     `src/lib/clinic-links.functions.ts`.
// A tradução A -> telas fica em `pacientes-gateway-fatia1.ts` (pura, testada) e
// o hook que liga as ServerFns em `pacientes-gateway.ts`.

import type { ErrorCode, LinkRevokeReason, PatientInput } from "@/types/fatia1";
import type { Especialidade, FormaPagamento } from "./glossario";

export type { PatientInput } from "@/types/fatia1";

/** patient_profiles.care_status */
export type SituacaoAtendimento = "em_avaliacao" | "ativo" | "pausado" | "alta";
/** patient_profiles.source */
export type OrigemPaciente = "fila" | "manual" | "importacao";
/** Abas de dados da lista (a aba "Fila de espera" usa a tela da fila). */
export type AbaListaPacientes = "em_atendimento" | "arquivados";

/**
 * Linha da lista (T2). Campos opcionais = o servidor não informou;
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

/** patient_coverages (cobertura principal). A parte A ainda não devolve. */
export type CoberturaPaciente = {
  tipo: "convenio" | "liminar"; // kind
  plano: string; // insurer_name
  numeroCarteirinha?: string | null; // card_number
  validadeCarteirinha?: string | null; // card_valid_until (YYYY-MM-DD)
};

/** patient_link_invites (o token fica só no servidor, como sha256). */
export type ConviteFamilia = {
  emailMascarado: string; // a partir de email_normalized
  criadoEm?: string | null; // created_at (timestamptz)
  expiraEm: string; // expires_at (timestamptz), no máximo 7 dias
  /** Só existe logo depois de criar: o servidor não guarda o link em claro. */
  link?: string;
};

/** patient_child_links (o vínculo ativo ou, se não houver, o último desfeito). */
export type VinculoFamilia = {
  status: "ativo" | "revogado";
  desde: string | null; // created_at do vínculo ativo
  aceitoPor: string | null; // nome de accepted_by_user_id
  revogadoEm?: string | null; // revoked_at
  revogadoPor?: string | null; // nome de quem desfez (a parte A ainda não informa)
  revogadoPeloLado?: "familia" | "clinica" | null; // revoked_by_side
  motivo?: MotivoDesfazer | null; // revoke_reason_code
};

export type PacienteFicha = PacienteResumo & {
  clinicId?: string;
  diagnostico?: string | null; // diagnosis_text (null para quem não vê dado clínico)
  cid?: string | null; // cid (idem)
  origem?: OrigemPaciente; // source
  arquivadoEm?: string | null; // archived_at
  /** child_cpf mascarado ("***.***.***-12"). O servidor omite para terapeuta. */
  cpfMascarado?: string | null;
  responsaveis?: Responsavel[];
  /** undefined = o servidor não informa (a tela não avisa "falta carteirinha"). */
  cobertura?: CoberturaPaciente | null;
  escola?: string | null; // school_info
  endereco?: string | null; // address
  contatoEmergencia?: string | null; // emergency_contacts
  observacoesRotina?: string | null; // family_routine
  conviteAtivo?: ConviteFamilia | null; // used_at, revoked_at nulos e expires_at > now()
  vinculo?: VinculoFamilia | null;
};

/** LINK_REVOKE_REASONS do contrato A. */
export type MotivoDesfazer = LinkRevokeReason;

/**
 * Erros que a tela trata:
 *  - sem_permissao: papel ou vínculo não permite (sem_acesso, nao_autenticado);
 *  - nao_encontrado: não existe ou é de outra clínica (mesmo texto, doc 52, 2.2);
 *  - recusado: regra de negócio recusou (dados_invalidos, motivo_obrigatorio...);
 *  - falha: rede ou erro interno.
 * `mensagem` vem do servidor em PT-BR simples (nunca erro cru do banco); sem
 * ela, a tela usa o texto genérico dela.
 */
export type ErroGateway = "sem_permissao" | "nao_encontrado" | "recusado" | "falha";

export type Falha = { ok: false; erro: ErroGateway; codigo?: ErrorCode; mensagem?: string };

export type ResultadoLista = { ok: true; pacientes: PacienteResumo[] } | Falha;
export type ResultadoFicha = { ok: true; paciente: PacienteFicha } | Falha;
export type ResultadoCriar =
  | {
      ok: true;
      id: string;
      /** Já existia outra criança com o mesmo nome e nascimento (aviso, não bloqueia). */
      duplicadoProvavel: boolean;
    }
  | Falha;
export type ResultadoSimples = { ok: true } | Falha;
export type ResultadoArquivar = { ok: true; sessoesCanceladas: number } | Falha;
export type ResultadoConvite =
  { ok: true; link: string; email: string; emailMascarado: string; expiraEm: string } | Falha;

export interface PacientesGateway {
  /** true quando as escritas chegam ao servidor de verdade. */
  readonly escritaDisponivel: boolean;
  listar(args: {
    clinicId: string;
    busca?: string;
    aba: AbaListaPacientes;
  }): Promise<ResultadoLista>;
  obter(args: { clinicId: string; pacienteId: string }): Promise<ResultadoFicha>;
  /** Entrada já validada com `patientInput` (src/types/fatia1.ts). */
  criar(input: PatientInput): Promise<ResultadoCriar>;
  atualizar(input: PatientInput & { patientId: string }): Promise<ResultadoFicha>;
  arquivar(args: {
    clinicId: string;
    pacienteId: string;
    motivo?: string;
  }): Promise<ResultadoArquivar>;
  /**
   * Cria o convite para um responsável legal com e-mail (S4/S5). O servidor
   * cancela o convite aberto anterior, se houver.
   */
  criarConvite(args: {
    clinicId: string;
    pacienteId: string;
    guardianId: string;
  }): Promise<ResultadoConvite>;
  cancelarConvite(args: { clinicId: string; pacienteId: string }): Promise<ResultadoSimples>;
  desfazerConexao(args: {
    clinicId: string;
    pacienteId: string;
    motivo: MotivoDesfazer;
    /** Obrigatório quando motivo = "outro". */
    detalhe?: string | null;
  }): Promise<ResultadoSimples>;
}
