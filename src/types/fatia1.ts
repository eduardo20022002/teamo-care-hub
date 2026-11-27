// ─── Contrato da fatia 1 · "Uma sessão, três leitores" (R4 · parte A) ───────
// Fonte única de tipos, enums e validações (zod) entre:
//   A (backend: migrações + ServerFns)   B (telas da clínica)
//   C (telas da família)                  D (convênio: autorização e saldo)
// Banco: migrações 20261127100000-100600 (doc 51), aplicadas no TEAmo - Dev.
// Regras: nomes de banco em inglês/snake (ex.: "receptionist"); rótulos de tela
// em português ficam em LABELS. Nada aqui importa código de servidor: este
// arquivo é seguro no cliente.
//
// Versão do contrato: muda só com aviso no LEIA-ME (patches/R4/A/).
import { z } from "zod";

export const FATIA1_CONTRACT_VERSION = "2026-11-27.4" as const; // .4 (INT-2): .3 da INT-1 (S4, recepção convida) + .3 do D2 (particular com canal, motivo e responsável financeiro) + .3 do C2 (FamilyInviteView, minNoticeHours/linkId, answer "pendente")

// ─── Utilitários ─────────────────────────────────────────────────────────────
const uuid = z.string().uuid();
/** Data local "AAAA-MM-DD" (fuso da clínica; nunca toISOString().slice(0,10)). */
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data inválida");
/** Hora local "HH:MM". */
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora inválida");

/** Envelope de resposta de TODAS as ServerFns novas. */
export type Result<T> =
  { ok: true; data: T } | { ok: false; error: ErrorCode; message: string; conflict?: SlotConflict };

/** Códigos estáveis: a tela decide o texto; `message` já vem em PT-BR simples. */
export const ERROR_CODES = [
  "nao_autenticado",
  "sem_acesso", // papel ou vínculo não permite (403 lógico)
  "nao_encontrado", // inclui "existe, mas é de outra clínica" (não vazar)
  "dados_invalidos",
  "conflito_horario", // terapeuta, sala ou criança no mesmo horário
  "convite_invalido", // expirado, usado, cancelado ou inexistente
  "convite_outro_email",
  "nao_e_dono_da_crianca",
  "crianca_ja_conectada",
  "vinculo_inativo",
  "motivo_obrigatorio",
  "aceite_particular_obrigatorio",
  "limite_plano",
  "muitas_tentativas", // rate limit de rota pública (preview do convite)
  "erro_interno",
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

// ─── Papéis ──────────────────────────────────────────────────────────────────
/** Todos existem no banco; a fatia 1 só OFERECE os 3 primeiros na tela (A1). */
export const CLINIC_ROLES = [
  "coordinator",
  "receptionist",
  "therapist",
  "at",
  "supervisor",
  "billing",
] as const;
export type ClinicRole = (typeof CLINIC_ROLES)[number];
export const FATIA1_ASSIGNABLE_ROLES = [
  "coordinator",
  "receptionist",
  "therapist",
] as const satisfies readonly ClinicRole[];

export const SPECIALTIES = [
  "aba",
  "fono",
  "to",
  "psicologia",
  "fisioterapia",
  "psicomotricidade",
  "musicoterapia",
  "psicopedagogia",
  "outra",
] as const;
export type Specialty = (typeof SPECIALTIES)[number];

/** Matriz "quem vê o quê" (doc 51 §2). B usa para esconder menus; o servidor decide de verdade. */
export const CAN = {
  readAllPatients: ["coordinator", "receptionist", "billing"],
  writePatients: ["coordinator", "receptionist"],
  readPatientCpf: ["coordinator", "receptionist"],
  manageCareTeam: ["coordinator"],
  manageAgenda: ["coordinator", "receptionist"],
  markOwnAttendance: ["therapist", "at", "supervisor"],
  inviteFamily: ["coordinator", "receptionist"], // decisão do Atlas (27/11)
  revokeFamilyLink: ["coordinator"],
  writeFamilyNote: ["coordinator", "therapist", "at", "supervisor"],
  unpublishFamilyNote: ["coordinator"],
  manageMembers: ["coordinator"],
} as const satisfies Record<string, readonly ClinicRole[]>;
export function can(role: ClinicRole | null | undefined, action: keyof typeof CAN): boolean {
  return !!role && (CAN[action] as readonly ClinicRole[]).includes(role);
}

// ─── Paciente da clínica ─────────────────────────────────────────────────────
export const PAYER_TYPES = ["particular", "convenio", "liminar", "misto"] as const;
export type PayerType = (typeof PAYER_TYPES)[number];
export const CARE_STATUSES = ["em_avaliacao", "ativo", "pausado", "alta"] as const;
export type CareStatus = (typeof CARE_STATUSES)[number];

export const guardianInput = z.object({
  id: uuid.optional(), // presente = editar
  fullName: z.string().trim().min(2).max(160),
  relationship: z.string().trim().min(2).max(40), // "mae", "pai", "avo"...
  phone: z.string().trim().max(30).optional().nullable(),
  email: z.string().trim().toLowerCase().email().max(255).optional().nullable(),
  cpf: z
    .string()
    .regex(/^\d{11}$/)
    .optional()
    .nullable(), // só coordenação/recepção enviam e leem (mascarado)
  isLegalGuardian: z.boolean(),
  isFinancialGuardian: z.boolean(),
});
export type GuardianInput = z.infer<typeof guardianInput>;

export const patientInput = z
  .object({
    clinicId: uuid,
    fullName: z.string().trim().min(2).max(160),
    birthdate: isoDate,
    payerType: z.enum(PAYER_TYPES),
    diagnosisText: z.string().trim().min(2).max(500), // "diagnóstico ou hipótese" (S52 T3)
    cid: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9][A-Z0-9.]{1,9}$/)
      .optional()
      .nullable(),
    specialties: z.array(z.enum(SPECIALTIES)).min(1),
    careStatus: z.enum(CARE_STATUSES).default("ativo"),
    childCpf: z
      .string()
      .regex(/^\d{11}$/)
      .optional()
      .nullable(), // A9: só para recibo de particular
    address: z.record(z.string(), z.string()).optional().nullable(), // usado em domicílio/escola
    school: z.string().trim().max(160).optional().nullable(),
    emergencyContact: z.string().trim().max(200).optional().nullable(),
    routineNotes: z.string().trim().max(1000).optional().nullable(),
    guardians: z.array(guardianInput).min(1).max(4),
    queueEntryId: uuid.optional().nullable(), // quando vem da fila
  })
  .refine((p) => p.payerType === "particular" || !!p.cid, {
    message: "CID obrigatório para convênio ou liminar",
    path: ["cid"],
  })
  .refine((p) => p.guardians.some((g) => g.isLegalGuardian), {
    message: "Indique ao menos um responsável legal",
    path: ["guardians"],
  });
export type PatientInput = z.infer<typeof patientInput>;

export interface GuardianView {
  id: string;
  fullName: string;
  relationship: string;
  phone: string | null;
  email: string | null;
  /** "***.***.*91-00" ou null; o número inteiro nunca vai à tela. Terapeuta recebe sempre null. */
  cpfMasked: string | null;
  isLegalGuardian: boolean;
  isFinancialGuardian: boolean;
  hasAppAccount: boolean;
}

export interface PatientListItem {
  id: string;
  fullName: string;
  birthdate: string;
  payerType: PayerType | null;
  careStatus: CareStatus;
  specialties: Specialty[];
  familyLink: FamilyLinkState;
  nextSessionAt: string | null; // "AAAA-MM-DDTHH:MM" local
  archived: boolean;
}

export interface PatientDetail extends PatientListItem {
  clinicId: string;
  diagnosisText: string | null;
  cid: string | null; // null para quem não vê dado clínico
  school: string | null;
  address: Record<string, string> | null;
  guardians: GuardianView[];
  careTeam: CareTeamMember[];
  link: FamilyLinkView | null;
  source: "fila" | "manual" | "importacao";
}

/** Projeção mínima por papel feita no servidor (regra 5 do CLAUDE.md). */
export const CARE_ROLES = ["terapeuta", "at", "supervisor"] as const;
export type CareRole = (typeof CARE_ROLES)[number];
export interface CareTeamMember {
  id: string;
  userId: string;
  name: string;
  careRole: CareRole;
  specialty: Specialty | null;
  startsOn: string;
  endsOn: string | null;
}
export const careTeamInput = z.object({
  clinicId: uuid,
  patientId: uuid,
  memberUserId: uuid,
  careRole: z.enum(CARE_ROLES),
  specialty: z.enum(SPECIALTIES).optional().nullable(),
});

// ─── Agenda ──────────────────────────────────────────────────────────────────
export const SESSION_LOCATIONS = ["clinica", "domicilio", "escola", "online"] as const;
export type SessionLocation = (typeof SESSION_LOCATIONS)[number];
export const SESSION_TYPES = [
  "terapeutica",
  "avaliacao",
  "devolutiva",
  "reposicao",
  "orientacao_pais",
] as const;
export type SessionType = (typeof SESSION_TYPES)[number];
export const SESSION_DURATIONS = [30, 40, 45, 50, 60, 90, 120, 180] as const;
export const SESSION_STATUSES = [
  "agendada",
  "realizada",
  "falta_justificada",
  "falta_nao_justificada",
  "cancelada_clinica",
  "cancelada_terapeuta",
] as const;
export type SessionStatus = (typeof SESSION_STATUSES)[number];
export const ABSENCE_REASONS = [
  "doenca",
  "consulta_medica",
  "compromisso_familiar",
  "imprevisto",
  "transporte",
  "clima",
  "escola",
  "sem_aviso",
  "terapeuta_ausente",
  "clinica_cancelou",
  "feriado",
  "pedido_familia",
  "outro",
] as const;
export type AbsenceReason = (typeof ABSENCE_REASONS)[number];
/**
 * Cobertura da sessão. "pendente_autorizacao" = "Aguardando liberação" na tela.
 * A5: além do saldo NÃO bloqueia; exige motivo (sem_cobertura) ou aceite do
 * responsável (particular). Quem calcula a cobertura é D (autorização/saldo).
 */
export const COVERAGE_STATUSES = [
  "nao_verificada",
  "coberta",
  "sem_cobertura",
  "particular",
  "pendente_autorizacao",
] as const;
export type CoverageStatus = (typeof COVERAGE_STATUSES)[number];
export const FAMILY_CONFIRMATIONS = ["pendente", "confirmada", "nao_vai"] as const;
export type FamilyConfirmation = (typeof FAMILY_CONFIRMATIONS)[number];

export const scheduleInput = z
  .object({
    clinicId: uuid,
    patientId: uuid,
    therapistUserId: uuid,
    specialty: z.enum(SPECIALTIES),
    location: z.enum(SESSION_LOCATIONS),
    roomId: uuid.optional().nullable(),
    locationNote: z.string().trim().max(200).optional().nullable(),
    sessionType: z.enum(SESSION_TYPES).default("terapeutica"),
    durationMinutes: z
      .number()
      .int()
      .refine((v) => (SESSION_DURATIONS as readonly number[]).includes(v), {
        message: "Duração fora da lista",
      }),
    startsOn: isoDate,
    startTime: hhmm,
    /** Semanal: 1 = segunda ... 7 = domingo; vazio = sessão avulsa em startsOn. */
    weekdays: z.array(z.number().int().min(1).max(7)).max(7).default([]),
    weeks: z.number().int().min(1).max(12).default(8),
    /** Cobertura decidida no alerta F2.3 (A5). */
    coverage: z
      .discriminatedUnion("status", [
        z.object({ status: z.literal("auto") }), // servidor pergunta a D e marca coberta/pendente
        z.object({ status: z.literal("sem_cobertura"), reason: z.string().trim().min(3).max(300) }),
        // R4-D2: só o responsável FINANCEIRO; canal e motivo obrigatórios;
        // agreedAt = quando aceitou (padrão: agora), sempre antes da sessão.
        z.object({
          status: z.literal("particular"),
          agreedGuardianId: uuid,
          agreedAt: z.string().datetime({ offset: true }).optional(),
          channel: z.enum(["presencial_assinado", "app_familia", "mensagem_escrita", "telefone"]),
          reason: z.string().trim().min(3).max(300),
        }),
      ])
      .default({ status: "auto" }),
  })
  .refine((s) => s.location !== "clinica" || !!s.roomId, {
    message: "Escolha a sala",
    path: ["roomId"],
  });
export type ScheduleInput = z.infer<typeof scheduleInput>;

export interface SlotConflict {
  kind: "terapeuta" | "sala" | "crianca";
  date: string;
  startTime: string;
  /** Próximo horário livre sugerido no mesmo dia, se houver. */
  suggestion: { date: string; startTime: string } | null;
}

export interface ClinicSessionView {
  id: string;
  clinicId: string;
  patientId: string | null; // null só em linhas legadas (patient_name)
  patientName: string;
  therapistUserId: string;
  therapistName: string;
  specialty: Specialty | null;
  date: string;
  startTime: string;
  durationMinutes: number | null;
  sessionType: SessionType;
  location: SessionLocation;
  roomId: string | null;
  roomName: string | null;
  status: SessionStatus;
  absenceReason: AbsenceReason | null;
  absenceReasonText: string | null;
  replacementOfSessionId: string | null;
  replacementDeadline: string | null;
  coverageStatus: CoverageStatus;
  coverageNote: string | null;
  insuranceAuthorizationId: string | null; // preenchido por D
  familyConfirmation: FamilyConfirmation;
  familyNote: string | null;
  familyConfirmedAt: string | null;
  recurringScheduleId: string | null;
  /** Presença não marcada há mais de 7 dias (S52 T9). */
  attendanceOverdue: boolean;
}

export const listSessionsInput = z.object({
  clinicId: uuid,
  from: isoDate,
  to: isoDate,
  therapistUserId: uuid.optional(),
  patientId: uuid.optional(),
  roomId: uuid.optional(),
});

export const attendanceInput = z
  .object({
    clinicId: uuid,
    sessionId: uuid,
    status: z.enum(SESSION_STATUSES),
    absenceReason: z.enum(ABSENCE_REASONS).optional().nullable(),
    absenceReasonText: z.string().trim().max(300).optional().nullable(),
    notifiedBy: z.enum(["familia", "clinica", "terapeuta"]).optional().nullable(),
    notifiedAt: z.string().datetime({ offset: true }).optional().nullable(),
    /** Obrigatório ao corrigir uma marcação já feita ("marcado errado"...). */
    changeReason: z.string().trim().max(200).optional().nullable(),
    actualStart: z.string().datetime({ offset: true }).optional().nullable(),
    actualEnd: z.string().datetime({ offset: true }).optional().nullable(),
  })
  .refine((a) => !a.status.startsWith("falta") || !!a.absenceReason, {
    message: "Informe o motivo da falta",
    path: ["absenceReason"],
  });
export type AttendanceInput = z.infer<typeof attendanceInput>;

export const rescheduleInput = z.object({
  clinicId: uuid,
  sessionId: uuid,
  scope: z.enum(["esta", "todas_as_proximas"]),
  date: isoDate.optional(),
  startTime: hhmm.optional(),
  therapistUserId: uuid.optional(),
  roomId: uuid.optional().nullable(),
  location: z.enum(SESSION_LOCATIONS).optional(),
});
export const cancelSessionInput = z.object({
  clinicId: uuid,
  sessionId: uuid,
  scope: z.enum(["esta", "todas_as_proximas"]),
  by: z.enum(["clinica", "terapeuta"]),
  reason: z.enum(ABSENCE_REASONS),
  reasonText: z.string().trim().max(300).optional().nullable(),
});
export const replacementInput = z.object({
  clinicId: uuid,
  originalSessionId: uuid,
  date: isoDate,
  startTime: hhmm,
  therapistUserId: uuid,
  roomId: uuid.optional().nullable(),
  location: z.enum(SESSION_LOCATIONS).default("clinica"),
});

export interface StatusHistoryEntry {
  fromStatus: SessionStatus | null;
  toStatus: SessionStatus;
  absenceReason: AbsenceReason | null;
  reason: string | null;
  changedByName: string | null;
  changedAt: string;
}

// ─── Vínculo com a família ───────────────────────────────────────────────────
export type FamilyLinkState = "sem_convite" | "convite_pendente" | "conectada" | "desfeita";
export const LINK_REVOKE_REASONS = ["alta", "mudou_de_clinica", "pedido_familia", "outro"] as const;
export type LinkRevokeReason = (typeof LINK_REVOKE_REASONS)[number];

export interface FamilyLinkView {
  state: FamilyLinkState;
  /** Convite pendente: link copiável (A7: sem envio externo). Só no retorno de createLinkInvite. */
  inviteExpiresAt: string | null;
  inviteEmail: string | null;
  connectedAt: string | null;
  connectedByName: string | null; // "por Ana QA"
  revokedAt: string | null;
  revokedBySide: "familia" | "clinica" | null;
  revokeReason: LinkRevokeReason | null;
}

export const createLinkInviteInput = z.object({
  clinicId: uuid,
  patientId: uuid,
  guardianId: uuid,
});
/** O token cru só existe nesta resposta; o banco guarda o hash. */
export interface CreatedLinkInvite {
  url: string;
  expiresAt: string;
  email: string;
}
export const cancelLinkInviteInput = z.object({ clinicId: uuid, patientId: uuid });
export const revokeLinkByClinicInput = z.object({
  clinicId: uuid,
  patientId: uuid,
  reason: z.enum(LINK_REVOKE_REASONS),
  reasonText: z.string().trim().max(300).optional().nullable(),
});

/**
 * A17: consentimento do vínculo é por responsável legal, com finalidade e
 * clínica identificadas, e está em redesenho pela Segurança. O contrato manda
 * a versão e as finalidades marcadas; o servidor grava no livro de
 * consentimento e guarda a referência em patient_child_links.consent_record_id.
 */
export const LINK_CONSENT_PURPOSES = ["vinculo_clinica", "vinculo_clinica_plano"] as const; // = CLINIC_LINK_PURPOSES do S4
export type LinkConsentPurpose = (typeof LINK_CONSENT_PURPOSES)[number];

/** C: tela do convite (antes de aceitar). Não exige login para ver; aceitar exige. */
export interface LinkInvitePreview {
  clinicName: string;
  patientFirstName: string; // só o primeiro nome
  inviteEmailMasked: string; // "an***@example.com"
  expiresAt: string;
  term: {
    kind: string;
    version: string;
    sha256: string;
    title: string;
    bodyMarkdown: string;
    purposes: { id: LinkConsentPurpose; label: string; required: boolean }[];
  };
  /** Crianças do usuário logado que ele pode vincular (dono). Vazio se não logado. */
  eligibleChildren: { id: string; name: string; birthdate: string }[];
}
/**
 * C2: visão do convite para a tela T6 (getFamilyLinkInviteServer). Sempre
 * responde com um estado; nunca devolve o e-mail sem máscara. Nome e
 * nascimento do cadastro, termo e crianças só para quem entrou com o e-mail
 * do convite (S5: nada da criança sem login).
 */
export const FAMILY_INVITE_STATES = [
  "valido",
  "vencido",
  "outro_email",
  "usado",
  "cancelado",
  "nao_encontrado",
] as const;
export type FamilyInviteState = (typeof FAMILY_INVITE_STATES)[number];
export interface FamilyInviteView {
  state: FamilyInviteState;
  clinicName: string;
  inviteEmailMasked: string;
  /** Com login e e-mail diferente do convite (E2): "você entrou como ...". */
  viewerEmailMasked: string | null;
  expiresAt: string | null;
  /** O responsável do convite é o legal? Sem isso, o aceite é recusado (S4). */
  viewerCanAccept: boolean;
  patientPreview: { name: string; birthdate: string } | null;
  term: { kind: string; version: string; sha256: string } | null;
  children: { id: string; name: string; birthdate: string; alreadyLinked: boolean }[];
}
export const acceptLinkInviteInput = z.object({
  token: z.string().min(32).max(128),
  childChoice: z.discriminatedUnion("mode", [
    z.object({ mode: z.literal("existente"), childId: uuid }),
    /** Cria a criança na conta da família a partir do cadastro (só nome e nascimento). */
    z.object({ mode: z.literal("criar_do_cadastro") }),
  ]),
  termVersion: z.string().min(1).max(40),
  termSha256: z.string().regex(/^[0-9a-f]{64}$/),
  purposes: z.array(z.object({ id: z.enum(LINK_CONSENT_PURPOSES), granted: z.boolean() })).min(1),
  guardianDeclaration: z.literal(true),
});
export const revokeLinkByFamilyInput = z.object({
  linkId: uuid,
  reasonText: z.string().trim().max(300).optional().nullable(),
});

// ─── Visão da família (C) ────────────────────────────────────────────────────
/** O que a família vê da clínica: nada de nota interna, guia, valores, outras crianças. */
export interface FamilyClinicLink {
  linkId: string;
  childId: string;
  clinicName: string;
  connectedAt: string;
  /** C2: nome da criança na conta da família (só para a própria família). */
  childName: string;
  /** C2: versão do termo aceito. */
  termVersion: string;
  /** Aviso "a clínica desfez a conexão", mostrado uma vez. */
  revokedNotice: { at: string; by: "clinica" | "familia" } | null;
}
export interface FamilyClinicSession {
  id: string;
  childId: string;
  /** C2: vínculo ativo que dá acesso à sessão. */
  linkId: string;
  /** C2: clinic_attendance_policies.min_notice_hours vigente (padrão 24). */
  minNoticeHours: number;
  clinicName: string;
  date: string;
  startTime: string;
  durationMinutes: number | null;
  specialty: Specialty | null;
  professionalFirstName: string;
  location: SessionLocation;
  roomName: string | null;
  /** Glossário S52 §6.4 aplicado no servidor ("Agendada", "Aconteceu", "Faltou"...). */
  status: SessionStatus;
  isReplacement: boolean;
  familyConfirmation: FamilyConfirmation;
  /** Pode mudar até o horário da sessão. */
  canChangeConfirmation: boolean;
  familyNote: string | null;
  /** Recado publicado pela clínica (F1-11), se houver. */
  clinicMessage: { body: string; publishedAt: string } | null;
}
export const familySessionsInput = z.object({
  childId: uuid.optional(),
  from: isoDate,
  to: isoDate,
});
export const familyConfirmInput = z
  .object({
    sessionIds: z.array(uuid).min(1).max(20), // "Confirmar as 3" do dia
    /** "pendente" (C2): a família desfaz a própria resposta ("Mudar"). */
    answer: z.enum(["confirmada", "nao_vai", "pendente"]),
    absenceReason: z
      .enum([
        "doenca",
        "consulta_medica",
        "compromisso_familiar",
        "imprevisto",
        "transporte",
        "outro",
      ])
      .optional(),
    note: z.string().trim().max(200).optional().nullable(),
  })
  .refine((f) => f.answer !== "nao_vai" || !!f.absenceReason, {
    message: "Conte o motivo",
    path: ["absenceReason"],
  });

// ─── Recado da sessão (F1-11, sem IA) ────────────────────────────────────────
export const familyNoteInput = z.object({
  clinicId: uuid,
  sessionId: uuid,
  body: z.string().trim().min(1).max(400),
  publish: z.boolean(),
});
export const unpublishFamilyNoteInput = z.object({
  clinicId: uuid,
  sessionId: uuid,
  reason: z.string().trim().min(3).max(200),
});
export interface FamilyNoteView {
  sessionId: string;
  body: string;
  status: "rascunho" | "publicado" | "despublicado";
  authorName: string;
  publishedAt: string | null;
}

// ─── Equipe ──────────────────────────────────────────────────────────────────
export interface ClinicMemberView {
  userId: string;
  name: string;
  email: string;
  role: ClinicRole;
  specialty: Specialty | null;
  council: { code: string | null; number: string | null; state: string | null };
  joinedAt: string | null; // null = convite pendente
  archived: boolean;
}
export const updateMemberInput = z.object({
  clinicId: uuid,
  userId: uuid,
  role: z.enum(CLINIC_ROLES).optional(),
  specialty: z.enum(SPECIALTIES).nullable().optional(),
  councilCode: z.string().max(10).nullable().optional(),
  councilNumber: z.string().max(20).nullable().optional(),
  councilState: z.string().length(2).nullable().optional(),
  archived: z.boolean().optional(),
});

/** Sessão do usuário na clínica: B usa para montar menu e rotas. */
export interface ClinicContext {
  clinicId: string;
  clinicName: string;
  role: ClinicRole;
  userId: string;
  settings: { familySeesInsurance: boolean; requireSupervisorReview: boolean };
}

// ─── Fronteira com D (convênio) ─────────────────────────────────────────────
/**
 * A15: autorização e saldo são de D. A não cria tabelas nem ServerFns de
 * autorização. A só precisa, ao agendar com coverage "auto", perguntar a D:
 *   resolveCoverageForSession(clinicId, patientId, specialty, date)
 *     -> { authorizationId: string | null; status: "coberta" | "pendente_autorizacao" | "sem_saldo" | "vencida" }
 * D implementa em src/lib/clinic-insurance.server.ts (só servidor). Enquanto D
 * não publicar, A marca "nao_verificada".
 */
export interface CoverageResolution {
  authorizationId: string | null;
  status: "coberta" | "pendente_autorizacao" | "sem_saldo" | "vencida";
}

// ─── ServerFns (nome · arquivo · método · entrada · saída · quem chama) ─────
/**
 * Lista fechada da fatia 1. Todas: requireSupabaseAuth, userId do contexto,
 * papel conferido no servidor (assertClinicRole / assertPatientAccess /
 * assertChildOwner em src/lib/clinic-roles.server.ts), campos mínimos por
 * papel, auditoria em audit_logs nos eventos marcados [AUD].
 */
export const FATIA1_SERVER_FNS = {
  // clinic-members.functions.ts (contexto, equipe)
  getClinicContextServer: {
    method: "GET",
    input: "{ clinicId? }",
    output: "ClinicContext",
    roles: "membro ativo",
  },
  listClinicMembersServer: {
    method: "GET",
    input: "{ clinicId }",
    output: "ClinicMemberView[]",
    roles: "coordinator, receptionist",
  },
  updateClinicMemberServer: {
    method: "POST",
    input: "updateMemberInput",
    output: "ClinicMemberView",
    roles: "coordinator [AUD]",
  },
  // clinic-patients.functions.ts
  listPatientsServer: {
    method: "GET",
    input: "{ clinicId, q?, careStatus?, archived? }",
    output: "PatientListItem[]",
    roles: "coordinator, receptionist, billing; equipe vê só os seus",
  },
  getPatientServer: {
    method: "GET",
    input: "{ clinicId, patientId }",
    output: "PatientDetail",
    roles: "can_read_patient",
  },
  createPatientServer: {
    method: "POST",
    input: "patientInput",
    output: "{ patientId; duplicateWarning: boolean }",
    roles: "coordinator, receptionist [AUD]",
  },
  updatePatientServer: {
    method: "POST",
    input: "patientInput & { patientId }",
    output: "PatientDetail",
    roles: "coordinator, receptionist [AUD]",
  },
  archivePatientServer: {
    method: "POST",
    input: "{ clinicId, patientId, reason }",
    output: "{ cancelledFutureSessions: number }",
    roles: "coordinator [AUD]",
  },
  setCareTeamServer: {
    method: "POST",
    input: "careTeamInput",
    output: "CareTeamMember",
    roles: "coordinator [AUD]",
  },
  endCareTeamServer: {
    method: "POST",
    input: "{ clinicId, careTeamId }",
    output: "void",
    roles: "coordinator [AUD]",
  },
  // clinic-agenda-f1.functions.ts (o clinic-agenda.functions.ts antigo fica intacto)
  listSessionsServer: {
    method: "GET",
    input: "listSessionsInput",
    output: "ClinicSessionView[]",
    roles: "coordinator, receptionist, billing; equipe: as suas",
  },
  scheduleSessionsServer: {
    method: "POST",
    input: "scheduleInput",
    output: "{ created: number; recurringScheduleId: string | null } | conflito_horario",
    roles: "coordinator, receptionist [AUD se sem_cobertura/particular]",
  },
  rescheduleSessionServer: {
    method: "POST",
    input: "rescheduleInput",
    output: "{ updated: number } | conflito_horario",
    roles: "coordinator, receptionist",
  },
  cancelSessionServer: {
    method: "POST",
    input: "cancelSessionInput",
    output: "{ cancelled: number }",
    roles: "coordinator, receptionist",
  },
  markAttendanceServer: {
    method: "POST",
    input: "attendanceInput",
    output: "ClinicSessionView",
    roles: "coordinator, receptionist; profissional só na própria [AUD]",
  },
  createReplacementServer: {
    method: "POST",
    input: "replacementInput",
    output: "ClinicSessionView",
    roles: "coordinator, receptionist",
  },
  getSessionHistoryServer: {
    method: "GET",
    input: "{ clinicId, sessionId }",
    output: "StatusHistoryEntry[]",
    roles: "quem lê a sessão",
  },
  // clinic-links.functions.ts
  createLinkInviteServer: {
    method: "POST",
    input: "createLinkInviteInput",
    output: "CreatedLinkInvite",
    roles: "coordinator [AUD]",
  },
  cancelLinkInviteServer: {
    method: "POST",
    input: "cancelLinkInviteInput",
    output: "void",
    roles: "coordinator [AUD]",
  },
  revokeLinkByClinicServer: {
    method: "POST",
    input: "revokeLinkByClinicInput",
    output: "void",
    roles: "coordinator [AUD]",
  },
  // family-clinic.functions.ts (C)
  getLinkInvitePreviewServer: {
    method: "GET",
    input: "{ token }",
    output: "LinkInvitePreview",
    roles: "público com rate limit; crianças só se logado",
  },
  getFamilyLinkInviteServer: {
    method: "GET",
    input: "{ token }",
    output: "FamilyInviteView",
    roles: "público com rate limit; dados da criança só com o e-mail do convite",
  },
  acceptLinkInviteServer: {
    method: "POST",
    input: "acceptLinkInviteInput",
    output: "FamilyClinicLink",
    roles: "dono da criança, e-mail exato [AUD]",
  },
  listFamilyClinicLinksServer: {
    method: "GET",
    input: "{}",
    output: "FamilyClinicLink[]",
    roles: "família",
  },
  revokeLinkByFamilyServer: {
    method: "POST",
    input: "revokeLinkByFamilyInput",
    output: "void",
    roles: "dono da criança [AUD]",
  },
  ackRevokedNoticeServer: {
    method: "POST",
    input: "{ linkId }",
    output: "void",
    roles: "dono da criança",
  },
  listFamilyClinicSessionsServer: {
    method: "GET",
    input: "familySessionsInput",
    output: "FamilyClinicSession[]",
    roles: "dono da criança ou cuidador com acesso, vínculo ativo",
  },
  confirmFamilySessionsServer: {
    method: "POST",
    input: "familyConfirmInput",
    output: "FamilyClinicSession[]",
    roles: "dono da criança ou cuidador admin [AUD]",
  },
  // clinic-family-notes.functions.ts
  saveFamilyNoteServer: {
    method: "POST",
    input: "familyNoteInput",
    output: "FamilyNoteView",
    roles: "quem atendeu ou coordinator [AUD ao publicar]",
  },
  unpublishFamilyNoteServer: {
    method: "POST",
    input: "unpublishFamilyNoteInput",
    output: "FamilyNoteView",
    roles: "coordinator [AUD]",
  },
} as const;
export type Fatia1ServerFnName = keyof typeof FATIA1_SERVER_FNS;

// ─── Rótulos de tela (PT-BR, sem gênero presumido) ───────────────────────────
export const LABELS = {
  role: {
    coordinator: "Coordenação",
    receptionist: "Recepção",
    therapist: "Terapeuta",
    at: "Aplicador(a) (AT)",
    supervisor: "Supervisão",
    billing: "Faturamento",
  },
  sessionStatusClinic: {
    agendada: "Agendada",
    realizada: "Realizada",
    falta_justificada: "Falta avisada",
    falta_nao_justificada: "Falta sem aviso",
    cancelada_clinica: "Cancelada pela clínica",
    cancelada_terapeuta: "Cancelada pelo profissional",
  },
  sessionStatusFamily: {
    agendada: "Agendada",
    realizada: "Aconteceu",
    falta_justificada: "Faltou (avisado)",
    falta_nao_justificada: "Faltou",
    cancelada_clinica: "Cancelada pela clínica",
    cancelada_terapeuta: "Cancelada pela clínica",
  },
  coverage: {
    nao_verificada: "Não verificada",
    coberta: "Coberta pelo plano",
    sem_cobertura: "Sem cobertura",
    particular: "Particular",
    pendente_autorizacao: "Aguardando liberação",
  },
  location: { clinica: "Na clínica", domicilio: "Em casa", escola: "Na escola", online: "On-line" },
  absenceReason: {
    doenca: "Doença",
    consulta_medica: "Consulta médica",
    compromisso_familiar: "Compromisso da família",
    imprevisto: "Imprevisto",
    transporte: "Transporte",
    clima: "Chuva ou clima",
    escola: "Atividade da escola",
    sem_aviso: "Sem aviso",
    terapeuta_ausente: "Profissional ausente",
    clinica_cancelou: "Clínica cancelou",
    feriado: "Feriado",
    pedido_familia: "Pedido da família",
    outro: "Outro",
  },
  familyLink: {
    sem_convite: "Família não conectada",
    convite_pendente: "Convite enviado",
    conectada: "Família conectada",
    desfeita: "Conexão desfeita",
  },
} as const;
