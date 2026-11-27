// ─── Glossário de tela da clínica (doc 52, seção 2.5) ────────────────────────
// Textos finais (DX-17). Mudança de texto passa por Design e Produto.

import { SESSION_DURATIONS } from "@/types/fatia1";

export type StatusSessao =
  | "agendada"
  | "realizada"
  | "falta_justificada"
  | "falta_nao_justificada"
  | "cancelada_clinica"
  | "cancelada_terapeuta";

export const STATUS_CLINICA: Record<StatusSessao, string> = {
  agendada: "Agendada",
  realizada: "Veio",
  falta_justificada: "Faltou (avisou)",
  falta_nao_justificada: "Faltou (sem aviso)",
  cancelada_clinica: "Cancelada pela clínica",
  cancelada_terapeuta: "Cancelada pela clínica",
};

export const STATUS_CANCELADOS: readonly StatusSessao[] = [
  "cancelada_clinica",
  "cancelada_terapeuta",
];

export type LocalSessao = "clinica" | "domicilio" | "escola" | "online";

export const LOCAL_ROTULO: Record<LocalSessao, string> = {
  clinica: "Clínica",
  domicilio: "Domicílio",
  escola: "Escola",
  online: "Online",
};

export type Especialidade =
  | "aba"
  | "fono"
  | "to"
  | "psicologia"
  | "fisioterapia"
  | "psicomotricidade"
  | "musicoterapia"
  | "psicopedagogia"
  | "outra";

export const ESPECIALIDADE_ROTULO: Record<Especialidade, string> = {
  aba: "ABA",
  fono: "Fono",
  to: "TO",
  psicologia: "Psicologia",
  fisioterapia: "Fisioterapia",
  psicomotricidade: "Psicomotricidade",
  musicoterapia: "Musicoterapia",
  psicopedagogia: "Psicopedagogia",
  outra: "Outra",
};

export const ESPECIALIDADES: readonly Especialidade[] = Object.keys(
  ESPECIALIDADE_ROTULO,
) as Especialidade[];

export type TipoSessao =
  "terapeutica" | "avaliacao" | "devolutiva" | "reposicao" | "orientacao_pais";

export const TIPO_SESSAO_ROTULO: Record<TipoSessao, string> = {
  terapeutica: "Terapia",
  avaliacao: "Avaliação",
  devolutiva: "Devolutiva",
  reposicao: "Reposição",
  orientacao_pais: "Orientação aos pais",
};

export type SituacaoCobertura =
  "nao_verificada" | "coberta" | "sem_cobertura" | "particular" | "pendente_autorizacao";

/** Etiqueta da cobertura na agenda e no Hoje. null = não mostra etiqueta. */
export const COBERTURA_ETIQUETA: Record<SituacaoCobertura, string | null> = {
  nao_verificada: null,
  coberta: null,
  sem_cobertura: "Aguardando liberação do plano",
  pendente_autorizacao: "Aguardando liberação do plano",
  particular: "Particular",
};

export type FormaPagamento = "convenio" | "particular" | "liminar" | "misto";

export const FORMA_PAGAMENTO_ROTULO: Record<FormaPagamento, string> = {
  convenio: "Plano de saúde",
  particular: "Particular",
  liminar: "Liminar",
  misto: "Misto",
};

/** Durações aceitas pelo contrato da parte A (SESSION_DURATIONS). */
export const DURACOES_MIN = SESSION_DURATIONS;

export const DIAS_SEMANA = [
  "domingo",
  "segunda",
  "terça",
  "quarta",
  "quinta",
  "sexta",
  "sábado",
] as const;
export const DIAS_SEMANA_PLURAL = [
  "domingos",
  "segundas",
  "terças",
  "quartas",
  "quintas",
  "sextas",
  "sábados",
] as const;
export const DIAS_SEMANA_TITULO = [
  "Domingo",
  "Segunda",
  "Terça",
  "Quarta",
  "Quinta",
  "Sexta",
  "Sábado",
] as const;
