// Fatia 1, parte C (telas da família) - contrato PROVISÓRIO com a parte A.
//
// O contrato oficial é `src/types/fatia1.ts` (parte A). Quando esta parte foi
// escrita (27/11/2026, madrugada), ele ainda não existia em nenhum patch. Os
// nomes abaixo seguem o modelo da R3-51 (migrações 20261127100100 e 100200):
// `patient_link_invites`, `patient_child_links`, `clinic_sessions.family_confirmation`,
// `clinic_attendance_policies.min_notice_hours`, `absence_reason_code`.
//
// Integração: quando `src/types/fatia1.ts` sair, a parte A (ou quem integra)
// troca os tipos daqui por re-exports de lá e liga `FamiliaClinicaGateway` às
// ServerFns de `family-clinic.functions.ts` e `clinic-family-link.functions.ts`.
// As telas só dependem desta interface. Ver patches/R4/C/LEIA-ME.md.
//
// Nada aqui guarda segredo nem dado real. Sem UUID na tela: ids só circulam
// entre componente e gateway.

// ── Vocabulário do banco (R3-51) ────────────────────────────────────────────
export type ClinicSessionStatus =
  | "agendada"
  | "realizada"
  | "falta_justificada"
  | "falta_nao_justificada"
  | "cancelada_clinica"
  | "cancelada_terapeuta"
  | "reposicao";

export type SessionLocation = "clinica" | "domicilio" | "escola" | "online";

/** clinic_sessions.family_confirmation */
export type FamilyConfirmation = "pendente" | "confirmada" | "nao_vai";

export type Specialty =
  | "aba"
  | "fono"
  | "to"
  | "psicologia"
  | "fisioterapia"
  | "psicomotricidade"
  | "musicoterapia"
  | "psicopedagogia"
  | "outra";

/** Motivo escolhido pela família no T11 (botões). */
export type FamilyAbsenceReason = "crianca_doente" | "imprevisto" | "outro";

/** Como o motivo da família vira `clinic_sessions.absence_reason_code` (R3-51). */
export const FAMILY_REASON_TO_ABSENCE_CODE: Record<FamilyAbsenceReason, string> = {
  crianca_doente: "doenca",
  imprevisto: "compromisso_familiar",
  outro: "outro",
};

/** Motivo da clínica ao desfazer a conexão (T12, lado da clínica). */
export type ClinicRevokeReason = "alta" | "mudou_de_clinica" | "pedido_da_familia" | "outro";

// ── Convite e aceite (T6) ───────────────────────────────────────────────────
export type InviteState =
  | "valido"
  | "vencido" // E1
  | "outro_email" // E2
  | "usado" // E3
  | "cancelado" // E7 (mesmo texto de E1)
  | "nao_encontrado";

export interface FamilyLinkInvitePreview {
  state: InviteState;
  clinicName: string;
  /** Contato cadastrado da clínica (E1). Nunca o fixo clinica@teamo.com.br. */
  clinicPhone: string | null;
  clinicEmail: string | null;
  /** E-mail do convite já mascarado pelo servidor (a***@example.com). */
  invitedEmailMasked: string;
  /** E2: e-mail da conta que entrou, já mascarado (C2). */
  viewerEmailMasked?: string | null;
  /** Termo vigente no banco (C2): versão e hash gravados no aceite. */
  term?: { version: string; sha256: string } | null;
  /** ISO. */
  expiresAt: string;
  /** Só nome e nascimento, para "Criar a partir do cadastro da clínica". */
  patientPreview: { name: string; birthDate: string } | null;
  /**
   * Quem está logado pode aceitar? Só o dono do perfil da criança aceita.
   * Um cuidador (cuidado compartilhado) recebe `false` e o nome de quem pode.
   */
  viewerCanAccept: boolean;
  ownerFirstName: string | null;
}

export interface FamilyChildOption {
  id: string;
  name: string;
  birthDate: string;
  /** E6: já conectada a esta clínica. */
  alreadyLinkedToThisClinic: boolean;
}

/**
 * Finalidades do consentimento do vínculo (T6, "uma a uma").
 * `vinculo_clinica` é obrigatória para conectar. `plano_saude` só existe
 * a partir da fatia 2 (A15/DX-14): nesta fatia a tela não oferece a caixa.
 */
export type LinkConsentPurpose = "vinculo_clinica" | "plano_saude";

export interface LinkConsentDecision {
  purpose: LinkConsentPurpose;
  granted: boolean;
}

export type ChildChoice =
  { kind: "existente"; childId: string } | { kind: "criar_do_cadastro_da_clinica" };

export interface AcceptLinkInput {
  inviteToken: string;
  child: ChildChoice;
  /** Só as finalidades MARCADAS pela pessoa. Nenhuma vem marcada. */
  decisions: LinkConsentDecision[];
  termKind: string;
  termVersion: string;
  /** Hash do texto do termo vigente (C2, vem do convite). */
  termSha256?: string;
  /** Declaração de responsável legal (o vínculo é por responsável legal). */
  guardianDeclaration: true;
}

export type AcceptLinkResult =
  | { ok: true; childName: string; clinicName: string }
  | {
      ok: false;
      code:
        | "INVALID" // vencido, usado ou cancelado
        | "OTHER_EMAIL"
        | "NOT_CHILD_OWNER"
        | "ALREADY_LINKED"
        | "CONSENT_REQUIRED"
        | "NETWORK";
    };

/**
 * Gravação plugável do consentimento do vínculo. A Segurança está redesenhando
 * o registro (missão S4). A tela chama só isto; quem integra escolhe a
 * implementação (hoje, a RPC `accept_patient_link_invite` da R3-51, que grava
 * em `consent_records` com purpose `vinculo_clinica`).
 */
export interface LinkConsentRecorder {
  acceptAndRecord(input: AcceptLinkInput): Promise<AcceptLinkResult>;
}

// ── Vínculo ativo e "Quem acompanha" (T12) ──────────────────────────────────
export interface FamilyClinicLink {
  linkId: string;
  clinicName: string;
  clinicPhone: string | null;
  childId: string;
  childName: string;
  /** ISO de patient_child_links.created_at */
  linkedAt: string;
  status: "ativo" | "revogado";
  revokedAt: string | null;
  revokedBySide: "familia" | "clinica" | null;
  termVersion: string;
  /** A família já viu o aviso único de "a clínica encerrou"? (E3 do F3) */
  revokeNoticeSeen: boolean;
}

// ── Sessões (T10, T11) ──────────────────────────────────────────────────────
export interface FamilyClinicSession {
  id: string;
  linkId: string;
  clinicName: string;
  clinicPhone: string | null;
  childName: string;
  specialty: Specialty;
  /** Só o primeiro nome do profissional (mínimo necessário). */
  professionalFirstName: string | null;
  location: SessionLocation;
  roomName: string | null;
  /** ISO, UTC no banco; a tela converte para America/Sao_Paulo. */
  startsAt: string;
  endsAt: string;
  status: ClinicSessionStatus;
  familyConfirmation: FamilyConfirmation;
  familyConfirmedAt: string | null;
  /** clinic_attendance_policies.min_notice_hours da clínica. */
  minNoticeHours: number;
  /** Sessão cancelada pela clínica com reposição prevista. */
  replacementPlanned: boolean;
}

export interface ConfirmSessionsInput {
  sessionIds: string[];
}

export interface NotifyAbsenceInput {
  sessionId: string;
  reason: FamilyAbsenceReason | null;
  /** Até 200 caracteres (clinic_sessions.family_note). */
  note: string | null;
  /** A família viu a regra de aviso mínimo antes de enviar (T11). */
  acknowledgedLateNotice: boolean;
}

export type WriteResult =
  { ok: true; at: string } | { ok: false; code: "NETWORK" | "PAST" | "NOT_FOUND" };

// ── Gateway: o que as telas da família precisam do backend ─────────────────
export interface FamiliaClinicaGateway {
  /** Identifica a implementação (para o selo "Protótipo"). */
  readonly kind: "prototipo" | "servidor" | "desligado";

  getInvite(token: string): Promise<FamilyLinkInvitePreview>;
  listMyChildrenForInvite(token: string): Promise<FamilyChildOption[]>;
  /** Delegado ao LinkConsentRecorder (plugável). */
  acceptInvite(input: AcceptLinkInput): Promise<AcceptLinkResult>;

  listMyClinicLinks(): Promise<FamilyClinicLink[]>;
  markRevokeNoticeSeen(linkId: string): Promise<void>;
  revokeLinkAsFamily(linkId: string): Promise<{ ok: boolean }>;

  /** Só sessões de vínculos ATIVOS (RLS + ServerFn). */
  listMyClinicSessions(range: { from: string; to: string }): Promise<FamilyClinicSession[]>;
  confirmSessions(input: ConfirmSessionsInput): Promise<WriteResult>;
  undoConfirmation(sessionId: string): Promise<WriteResult>;
  notifyAbsence(input: NotifyAbsenceInput): Promise<WriteResult>;
}

/** Lado da clínica do T12 (ServerFn da parte A, tela encaixada pela parte B). */
export interface ClinicaDesfazerConexaoGateway {
  revokeLinkAsClinic(input: {
    patientId: string;
    reason: ClinicRevokeReason;
    note: string | null;
  }): Promise<{ ok: boolean }>;
}
