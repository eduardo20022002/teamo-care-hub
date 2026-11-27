// Fase 5 — Módulo Financeiro e Convênios

export type AuthorizationStatus =
  | 'ativa'
  | 'vencendo'
  | 'vencida'
  | 'renovacao_em_andamento'
  | 'encerrada';

export type PaymentStatus = 'pendente' | 'pago' | 'em_atraso';

export interface InsuranceAuthorization {
  id: string;
  clinic_id: string;
  patient_profile_id: string;
  insurance_plan: string;
  authorization_number: string;
  valid_from: string;          // date ISO
  valid_until: string;         // date ISO
  sessions_authorized: number;
  sessions_used: number;
  sessions_remaining: number;  // GENERATED column
  status: AuthorizationStatus;
  archived: boolean;
  notes?: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  // JOIN
  patient_name?: string;
}

export interface ClinicPaymentRecord {
  id: string;
  clinic_id: string;
  patient_profile_id: string;
  payment_type: 'convenio' | 'particular' | 'misto';
  reference_month: string;    // date ISO — primeiro dia do mês
  amount_cents?: number | null;
  status: PaymentStatus;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

export type AuthorizationAlertLevel = 'info' | 'warning' | 'critical';

export interface AuthorizationAlert {
  authorizationId: string;
  patientProfileId: string;
  patientName: string;
  insurancePlan: string;
  authorizationNumber: string;
  daysUntilExpiry: number;
  sessionsRemaining: number;
  alertLevel: AuthorizationAlertLevel;
}

// ─── Labels e helpers ────────────────────────────────────────────────────────

export const AUTHORIZATION_STATUS_LABELS: Record<AuthorizationStatus, string> = {
  ativa:                    'Ativa',
  vencendo:                 'Vencendo',
  vencida:                  'Vencida',
  renovacao_em_andamento:   'Renovação em andamento',
  encerrada:                'Encerrada',
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  pendente:  'Pendente',
  pago:      'Pago',
  em_atraso: 'Em atraso',
};

/** Retorna alertLevel baseado em dias até o vencimento */
export function getAlertLevel(daysUntilExpiry: number): AuthorizationAlertLevel {
  if (daysUntilExpiry < 0) return 'critical';
  if (daysUntilExpiry <= 10) return 'critical';
  if (daysUntilExpiry <= 30) return 'warning';
  return 'info';
}

/** Classes Tailwind para badge de validade */
export const VALIDITY_BADGE_CLASSES: Record<AuthorizationAlertLevel, { bg: string; text: string; border: string }> = {
  info:     { bg: 'bg-green-50',  text: 'text-green-700',  border: 'border-green-200'  },
  warning:  { bg: 'bg-yellow-50', text: 'text-yellow-700', border: 'border-yellow-200' },
  critical: { bg: 'bg-red-50',    text: 'text-red-700',    border: 'border-red-200'    },
};

// ─── R4-D · Convênio da fatia 1: saldo por senha, cobertura e alertas ────────
// Contrato entre o banco (views v_authorization_balance e v_session_coverage,
// tabela insurance_authorization_alerts), as ServerFns de
// clinic-insurance.functions.ts e os componentes de components/clinica/convenio.
// Nada aqui carrega valor em reais, número de guia ou a senha em claro.

export type InsuranceSpecialty =
  | 'aba'
  | 'fono'
  | 'to'
  | 'psicologia'
  | 'fisioterapia'
  | 'psicomotricidade'
  | 'musicoterapia'
  | 'psicopedagogia'
  | 'outra';

export const SPECIALTY_LABELS: Record<InsuranceSpecialty, string> = {
  aba:              'ABA',
  fono:             'Fonoaudiologia',
  to:               'Terapia ocupacional',
  psicologia:       'Psicologia',
  fisioterapia:     'Fisioterapia',
  psicomotricidade: 'Psicomotricidade',
  musicoterapia:    'Musicoterapia',
  psicopedagogia:   'Psicopedagogia',
  outra:            'Outra terapia',
};

/** Situação calculada pela view (não é o status gravado). */
export type BalanceSituation =
  | 'normal'
  | 'atencao'
  | 'esgotada'
  | 'vencida'
  | 'encerrada'
  | 'negada'
  | 'cancelada'
  | 'solicitada';

/** Uma linha de v_authorization_balance, já no formato da tela. */
export interface AuthorizationBalance {
  authorizationId: string;
  patientId: string;
  specialty: InsuranceSpecialty | null;
  insurancePlan: string;
  validFrom: string;          // YYYY-MM-DD
  validUntil: string;         // YYYY-MM-DD
  status: string;
  renewalOf: string | null;
  renewedBy: string | null;
  sessionsAuthorized: number;
  sessionsDone: number;
  sessionsRemaining: number;  // nunca negativo
  sessionsOver: number;       // realizadas acima do autorizado (não faturáveis)
  sessionsScheduled: number;  // agendadas de hoje até a validade
  sessionsScheduled14d: number;
  remainingAfterScheduled: number;
  daysToExpiry: number;
  situation: BalanceSituation;
  legacyDivergent: boolean;   // contador antigo diverge da view (R5)
  passwordMasked: string | null; // "****AB45"; null para terapeuta e família
  hasPassword: boolean;          // "Senha cadastrada: sim/não" (todos os papéis que veem o saldo)
  canRevealPassword: boolean;    // coordenação e faturamento: botão "Mostrar" (auditado)
}

/** Situação de uma sessão frente à senha (V05, V06, V07). */
export type SessionCoverage =
  | 'coberta'
  | 'sem_autorizacao'
  | 'fora_da_validade'
  | 'acima_do_autorizado'
  | 'particular'
  | 'nao_se_aplica';

/** Canal do aceite do particular (tabela session_private_agreements). */
export type PrivateAgreementChannel =
  | 'presencial_assinado'
  | 'app_familia'
  | 'mensagem_escrita'
  | 'telefone';

export const PRIVATE_AGREEMENT_CHANNEL_LABELS: Record<PrivateAgreementChannel, string> = {
  presencial_assinado: 'Presencial, com termo assinado',
  app_familia:         'Pelo app da família',
  mensagem_escrita:    'Mensagem escrita (WhatsApp, e-mail)',
  telefone:            'Telefone (colher assinatura até a próxima sessão)',
};

/** Decisão gravada na sessão (coluna coverage_status, da parte A). */
export type CoverageDecision =
  | 'nao_verificada'
  | 'coberta'
  | 'sem_cobertura'
  | 'particular'
  | 'pendente_autorizacao';

/** Resultado da escolha automática de senha para uma data (antes de salvar). */
export type AuthorizationPick =
  | { kind: 'coberta'; authorizationId: string; remainingBefore: number; authorized: number }
  | { kind: 'acima_do_autorizado'; authorizationId: string; authorized: number }
  | { kind: 'escolher'; options: AuthorizationOption[] }
  | { kind: 'fora_da_validade'; lastValidUntil: string; options: AuthorizationOption[] }
  | { kind: 'sem_autorizacao' };

export interface AuthorizationOption {
  authorizationId: string;
  specialty: InsuranceSpecialty | null;
  validFrom: string;
  validUntil: string;
  sessionsRemaining: number;
  sessionsAuthorized: number;
  /** autorizadas - realizadas - agendadas: vagas para agendar (P1-2). */
  remainingAfterScheduled: number;
}

/** As 3 saídas do aviso "Sem cobertura" (PRD 50 F1-06; doc 52 T8, DX-05). */
export type UncoveredChoice = 'pendente_autorizacao' | 'sem_cobertura' | 'particular';

export const UNCOVERED_CHOICE_LABELS: Record<UncoveredChoice, string> = {
  pendente_autorizacao: 'Marcar como aguardando liberação do plano',
  sem_cobertura:        'Marcar como sem cobertura',
  particular:           'Marcar como particular',
};

export type InsuranceAlertKind =
  | 'vence_30'
  | 'vence_15'
  | 'vence_7'
  | 'vencida'
  | 'saldo_esgotado'
  | 'saldo_insuficiente'
  | 'sessao_sem_autorizacao';

/** Alerta pronto para a lista do "Hoje" (já deduplicado). */
export interface InsuranceAlert {
  key: string;                 // estável: tipo + autorização ou sessão
  kind: InsuranceAlertKind;
  storedId: string | null;     // id em insurance_authorization_alerts (tarefa do job)
  authorizationId: string | null;
  sessionId: string | null;
  patientId: string;
  patientName: string;
  specialty: InsuranceSpecialty | null;
  title: string;
  detail: string;
  action: 'renovar' | 'ligar_autorizacao';
  actionLabel: string;
  severity: 'atencao' | 'urgente';
  dueDate: string | null;
}
