// ─── Presença e falta: regras puras (doc 52, T9; DX-06) ──────────────────────
// Sem React e sem rede. A entrada enviada segue attendanceInput (parte A).

import { LABELS, type AbsenceReason, type AttendanceInput, type ErrorCode } from "@/types/fatia1";
import type {
  AuthorizationBalance,
  InsuranceSpecialty,
  PrivateAgreementChannel,
} from "@/types/clinic-financial";
import { formatDateBR, specialtyLabel } from "@/lib/clinic-insurance.rules";
import { horaCurta } from "./agendamento";
import type { StatusSessao } from "./glossario";
import type { AvisoCoberturaEscolha } from "@/components/clinica/convenio/AvisoCobertura";

export const DESFAZER_MS = 10_000;

/** Motivo gravado quando a pessoa usa "Desfazer" (o servidor exige motivo para corrigir). */
export const MOTIVO_DESFAZER = "Desfeito pelo botão Desfazer";

export const ERRO_PRESENCA =
  "Não conseguimos registrar a presença. Nada foi alterado. Tente de novo.";
export const ERRO_DESFAZER = "Não conseguimos desfazer. Nada foi alterado. Tente de novo.";

export type MarcaPresenca = "veio" | "faltou_avisou" | "faltou_sem_aviso";

export function statusDaMarca(m: MarcaPresenca): StatusSessao {
  return m === "veio"
    ? "realizada"
    : m === "faltou_avisou"
      ? "falta_justificada"
      : "falta_nao_justificada";
}

/**
 * Motivos que a família pode ter avisado (ABSENCE_REASONS, sem os que são da
 * clínica: sem aviso, profissional ausente, clínica cancelou, feriado).
 */
const MOTIVOS_DA_FAMILIA = [
  "doenca",
  "consulta_medica",
  "compromisso_familiar",
  "imprevisto",
  "transporte",
  "clima",
  "escola",
  "pedido_familia",
  "outro",
] as const satisfies readonly AbsenceReason[];

export type MotivoFalta = (typeof MOTIVOS_DA_FAMILIA)[number];

export const MOTIVOS_FALTA_AVISADA: readonly { codigo: MotivoFalta; rotulo: string }[] =
  MOTIVOS_DA_FAMILIA.map((codigo) => ({ codigo, rotulo: LABELS.absenceReason[codigo] }));

/**
 * Motivo enviado junto com a falta. O servidor exige absenceReason em toda
 * falta: "sem_aviso" quando a família não avisou; o escolhido quando avisou.
 */
export function motivoDaMarca(
  m: MarcaPresenca,
  motivo: MotivoFalta = "outro",
): { absenceReason: AbsenceReason; notifiedBy: "familia" | null } | null {
  if (m === "veio") return null;
  if (m === "faltou_sem_aviso") return { absenceReason: "sem_aviso", notifiedBy: null };
  return { absenceReason: motivo, notifiedBy: "familia" };
}

/** Entrada de markAttendanceServer para a marca escolhida. */
export function entradaDaMarca(
  clinicId: string,
  sessionId: string,
  m: MarcaPresenca,
  motivo?: MotivoFalta,
): AttendanceInput {
  const falta = motivoDaMarca(m, motivo);
  return {
    clinicId,
    sessionId,
    status: statusDaMarca(m),
    ...(falta ? { absenceReason: falta.absenceReason, notifiedBy: falta.notifiedBy } : {}),
  };
}

/** Entrada do "Desfazer": volta para agendada, com o motivo que o servidor exige. */
export function entradaDoDesfazer(clinicId: string, sessionId: string): AttendanceInput {
  return { clinicId, sessionId, status: "agendada", changeReason: MOTIVO_DESFAZER };
}

/** Texto do erro: a mensagem do Result (já em PT-BR simples) ou o texto padrão. Nunca cru. */
export function textoDoErroDePresenca(
  res: { error?: ErrorCode | string; message?: string } | null | undefined,
  padrao: string = ERRO_PRESENCA,
): string {
  if (!res || !res.message || res.error === "erro_interno") return padrao;
  return res.message;
}

/** Os botões só aparecem em sessão de hoje ou do passado, ainda agendada. */
export function mostraBotoesDePresenca(
  s: { session_date: string; status: string },
  hoje: string,
): boolean {
  return s.status === "agendada" && s.session_date <= hoje;
}

const relogioSP = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** "AAAA-MM-DDTHH:MM" de agora em São Paulo (mesma régua do servidor). */
export function agoraEmSaoPaulo(now: Date = new Date()): string {
  const p: Record<string, string> = {};
  for (const part of relogioSP.formatToParts(now)) p[part.type] = part.value;
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/**
 * Doc 66 N-02: "Veio" e "Não avisou" só depois do horário de início (o servidor
 * recusa antes). Antes disso, a tela oferece só a falta avisada com antecedência.
 */
export function sessaoJaComecou(
  s: { session_date: string; start_time: string },
  now: Date = new Date(),
): boolean {
  return `${s.session_date}T${s.start_time.slice(0, 5)}` <= agoraEmSaoPaulo(now);
}

/** Sessão de mais de 7 dias atrás sem presença: etiqueta âmbar e entra na contagem do Hoje. */
export function presencaAtrasada(
  s: { session_date: string; status: string },
  hoje: string,
  limite: string,
): boolean {
  return s.status === "agendada" && s.session_date < hoje && s.session_date <= limite;
}

export function avisoDaMarca(m: MarcaPresenca): string {
  return m === "veio" ? "Presença marcada." : "Falta registrada.";
}

/** Nome acessível completo, ex.: "Marcar que Criança QA 1 veio à sessão das 9h". */
export function nomeAcessivelVeio(crianca: string, inicio: string): string {
  return `Marcar que ${crianca} veio à sessão das ${horaCurta(inicio)}`;
}

export function nomeAcessivelFaltou(crianca: string, inicio: string): string {
  return `Marcar que ${crianca} faltou à sessão das ${horaCurta(inicio)}`;
}

// ─── Sessão acima do autorizado (a "9ª de 8", doc 46 §5.3 caso 4) ────────────

export type AvisoDePresenca = {
  title: string;
  text: string;
  uncoveredDates: string[];
  coveredCount: number;
};

export type SessaoComCobertura = {
  session_date: string;
  status: string;
  specialty: string | null;
  coverage_status: string;
  insurance_authorization_id: string | null;
};

/**
 * Ao marcar "Veio": a sessão está sem cobertura (coverage_status) ou a senha
 * ligada a ela já não tem saldo (v_authorization_balance, parte D)? Então pede
 * confirmação antes de gravar. Particular nunca pede.
 */
export function avisoAntesDoVeio(
  s: SessaoComCobertura,
  saldos: AuthorizationBalance[] | null | undefined,
): AvisoDePresenca | null {
  if (s.status !== "agendada" || s.coverage_status === "particular") return null;
  const saldo = s.insurance_authorization_id
    ? (saldos ?? []).find((b) => b.authorizationId === s.insurance_authorization_id)
    : undefined;
  const esgotada = !!saldo && saldo.sessionsRemaining <= 0;
  if (s.coverage_status !== "sem_cobertura" && !esgotada) return null;
  const terapia = specialtyLabel((saldo?.specialty ?? s.specialty) as InsuranceSpecialty | null);
  const n = saldo?.sessionsAuthorized ?? 0;
  const text = saldo
    ? `O plano liberou ${n} ${n === 1 ? "sessão" : "sessões"} de ${terapia}, válida até ${formatDateBR(saldo.validUntil)}, e ${n === 1 ? "ela já foi usada" : "todas já foram usadas"}. Esta sessão fica sem cobertura e não pode ser cobrada do plano. O que fazer?`
    : "Esta sessão está sem cobertura do plano e não pode ser cobrada dele. O que fazer?";
  return {
    title: "Esta sessão passa do que o plano liberou",
    text,
    uncoveredDates: [s.session_date],
    coveredCount: 0,
  };
}

// ─── Escolha do aviso -> chamada de D (decideSessionCoverageServer / link) ───

/**
 * Mesma escolha de <AvisoCobertura/> (D2): o particular traz o responsável
 * FINANCEIRO que aceitou, quando, por qual canal e o motivo.
 */
export type EscolhaDeCobertura = AvisoCoberturaEscolha;

export type DecisaoDeCobertura =
  | { tipo: "decidir"; choice: "pendente_autorizacao" | "sem_cobertura"; reason?: string }
  | {
      tipo: "decidir";
      choice: "particular";
      guardianId: string;
      agreedAt: string;
      channel: PrivateAgreementChannel;
      reason: string;
    }
  | { tipo: "ligar"; authorizationId: string };

/** Corpo de decideSessionCoverageServer (sem o "tipo" interno). */
export function dadosDaDecisao(d: Extract<DecisaoDeCobertura, { tipo: "decidir" }>) {
  const { tipo: _tipo, ...rest } = d;
  return rest;
}

/** O que gravar em D depois da escolha (contrato D2 para o particular). */
export function decisaoDaEscolha(e: EscolhaDeCobertura): DecisaoDeCobertura | null {
  switch (e.choice) {
    case "pendente_autorizacao":
      return { tipo: "decidir", choice: "pendente_autorizacao", reason: e.note || undefined };
    case "sem_cobertura":
      return { tipo: "decidir", choice: "sem_cobertura", reason: e.reason };
    case "particular":
      return {
        tipo: "decidir",
        choice: "particular",
        guardianId: e.guardianId,
        agreedAt: e.agreedAt,
        channel: e.channel,
        reason: e.reason,
      };
    case "outra_autorizacao":
      return { tipo: "ligar", authorizationId: e.authorizationId };
    default:
      return null;
  }
}
