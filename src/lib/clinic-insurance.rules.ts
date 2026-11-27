// R4-D · Regras puras do convênio da fatia 1 (sem banco, sem rede).
// Usadas pelas ServerFns de clinic-insurance.functions.ts e pelos componentes
// de components/clinica/convenio. Espelham as regras do banco:
//  - saldo = autorizadas - realizadas dentro da validade (v_authorization_balance);
//  - V05 sem autorização, V06 fora da validade, V07 acima do autorizado;
//  - marcos de alerta 30/15/7 (insurance_alert_milestone).
// Datas "YYYY-MM-DD" são datas civis de São Paulo (doc 03: nada de UTC).
import { todayISODate } from "@/lib/date";
import type {
  AuthorizationBalance,
  AuthorizationOption,
  AuthorizationPick,
  InsuranceAlert,
  InsuranceAlertKind,
  InsuranceSpecialty,
} from "@/types/clinic-financial";
import { SPECIALTY_LABELS } from "@/types/clinic-financial";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Dias entre duas datas civis (b - a), sem fuso nem horário de verão. */
export function daysBetween(a: string, b: string): number {
  const [ya, ma, da] = a.split("-").map(Number);
  const [yb, mb, db] = b.split("-").map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86_400_000);
}

/** "15/12/2026" a partir de "2026-12-15". */
export function formatDateBR(iso: string): string {
  if (!DATE_RE.test(iso)) return iso;
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

/** Marco do alerta para N dias até vencer. Igual a public.insurance_alert_milestone. */
export function alertMilestone(daysToExpiry: number): "vence_30" | "vence_15" | "vence_7" | null {
  if (!Number.isFinite(daysToExpiry) || daysToExpiry < 0 || daysToExpiry > 30) return null;
  if (daysToExpiry <= 7) return "vence_7";
  if (daysToExpiry <= 15) return "vence_15";
  return "vence_30";
}

export function specialtyLabel(s: InsuranceSpecialty | null | undefined): string {
  return s ? (SPECIALTY_LABELS[s] ?? "Terapia") : "Terapia";
}

/** "5 de 8 restantes". */
export function formatSaldo(remaining: number, authorized: number): string {
  return `${Math.max(remaining, 0)} de ${authorized} restantes`;
}

/**
 * Senha mascarada: só os 4 últimos caracteres (REVISAO-CONVENIOS §3.2; com 2,
 * duas senhas parecidas se confundem). Senha com até 4 caracteres não mostra nada.
 * Nunca devolve a senha inteira.
 */
export function maskPassword(password: string | null | undefined): string | null {
  if (!password) return null;
  const tail = password.length > 4 ? password.slice(-4) : "";
  return `****${tail}`;
}

/**
 * O que cada papel vê da senha da autorização (REVISAO-CONVENIOS §3.2):
 *  - "revelar": coordenação e faturamento. Mascarada por padrão; botão "Mostrar"
 *    chama revealAuthorizationPasswordServer, que audita cada clique.
 *  - "final": recepção. Só os 4 últimos caracteres, sem "Mostrar".
 *  - "nenhum": terapeuta, AT, supervisão e família. Só "senha cadastrada: sim/não".
 */
export type PasswordAccess = "revelar" | "final" | "nenhum";
export function passwordAccess(role: string | null | undefined): PasswordAccess {
  if (role === "coordinator" || role === "billing") return "revelar";
  if (role === "receptionist") return "final";
  return "nenhum";
}

// ─── Cadastro e renovação (F1-05) ────────────────────────────────────────────

export interface AuthorizationInput {
  specialty: string | null | undefined;
  authorizationNumber: string;
  validFrom: string;
  validUntil: string;
  sessionsAuthorized: number;
}

/** Erros em linguagem simples. Lista vazia = pode gravar. */
export function validateAuthorizationInput(input: AuthorizationInput): string[] {
  const errors: string[] = [];
  if (!input.specialty) errors.push("Escolha a terapia desta autorização.");
  if (!input.authorizationNumber || !input.authorizationNumber.trim()) {
    errors.push("Informe o número da autorização.");
  }
  if (!DATE_RE.test(input.validFrom)) errors.push("Informe a data de início.");
  if (!DATE_RE.test(input.validUntil)) errors.push("Informe até quando a autorização vale.");
  if (
    DATE_RE.test(input.validFrom) &&
    DATE_RE.test(input.validUntil) &&
    input.validUntil < input.validFrom
  ) {
    errors.push("A validade não pode ser antes da data de início.");
  }
  if (!Number.isInteger(input.sessionsAuthorized) || input.sessionsAuthorized <= 0) {
    errors.push("A quantidade de sessões precisa ser maior que zero.");
  }
  return errors;
}

// ─── Ligação sessão-senha (F1-06, V05-V07) ───────────────────────────────────

export interface CandidateAuthorization extends AuthorizationOption {
  clinicId: string;
  patientId: string;
  status: string;
  deletedAt?: string | null;
}

const LIBERADAS = new Set(["ativa", "parcial", "vencendo", "renovacao_em_andamento"]);

/** Vagas já usadas na projeção, por senha (número = vale para a senha escolhida). */
export type UsedSlots = number | Record<string, number>;

/**
 * Escolhe a senha para uma sessão. Nunca adivinha:
 *  - mesma clínica, mesma criança, mesma especialidade, liberada e válida na data;
 *  - uma só -> usa (e avisa se já está acima do autorizado, V07);
 *  - duas ou mais -> pede escolha;
 *  - nenhuma válida mas existe da especialidade -> "fora da validade" (V06), 3 saídas;
 *  - nenhuma -> "sem autorização" (V05).
 * Vaga = autorizadas - realizadas - agendadas (REVISAO-CONVENIOS P1-2): com 8
 * liberadas, 3 feitas e 5 marcadas, a 9ª é "acima do autorizado".
 * `used` = vagas que o próprio lote já tomou (número ou por senha). Valor
 * negativo devolve a vaga da própria sessão quando ela já estava agendada na senha.
 */
export function pickAuthorization(
  candidates: CandidateAuthorization[],
  session: {
    clinicId: string;
    patientId: string;
    specialty: InsuranceSpecialty | null;
    date: string;
  },
  used: UsedSlots = 0,
): AuthorizationPick {
  const same = candidates.filter(
    (c) =>
      c.clinicId === session.clinicId &&
      c.patientId === session.patientId &&
      !c.deletedAt &&
      LIBERADAS.has(c.status) &&
      (session.specialty == null || c.specialty == null || c.specialty === session.specialty),
  );
  const valid = same.filter((c) => c.validFrom <= session.date && session.date <= c.validUntil);

  if (valid.length > 1) {
    return { kind: "escolher", options: valid.map(toOption) };
  }
  if (valid.length === 1) {
    const a = valid[0];
    const taken = typeof used === "number" ? used : (used[a.authorizationId] ?? 0);
    const remainingBefore = a.remainingAfterScheduled - taken;
    if (remainingBefore <= 0) {
      return {
        kind: "acima_do_autorizado",
        authorizationId: a.authorizationId,
        authorized: a.sessionsAuthorized,
      };
    }
    return {
      kind: "coberta",
      authorizationId: a.authorizationId,
      remainingBefore,
      authorized: a.sessionsAuthorized,
    };
  }
  if (same.length > 0) {
    const last = [...same].sort((x, y) => (x.validUntil < y.validUntil ? 1 : -1))[0];
    return { kind: "fora_da_validade", lastValidUntil: last.validUntil, options: [] };
  }
  return { kind: "sem_autorizacao" };
}

function toOption(c: CandidateAuthorization): AuthorizationOption {
  return {
    authorizationId: c.authorizationId,
    specialty: c.specialty,
    validFrom: c.validFrom,
    validUntil: c.validUntil,
    sessionsRemaining: c.sessionsRemaining,
    sessionsAuthorized: c.sessionsAuthorized,
    remainingAfterScheduled: c.remainingAfterScheduled,
  };
}

/**
 * Agendamento em lote (T8): aplica pickAuthorization a cada data, em ordem,
 * consumindo o saldo na projeção. Devolve as datas cobertas e as que não são.
 */
export function planCoverage(
  candidates: CandidateAuthorization[],
  session: { clinicId: string; patientId: string; specialty: InsuranceSpecialty | null },
  dates: string[],
): { date: string; pick: AuthorizationPick }[] {
  // As datas do próprio lote também tomam vaga (além das já agendadas na senha).
  const used: Record<string, number> = {};
  return [...dates].sort().map((date) => {
    const pick = pickAuthorization(candidates, { ...session, date }, used);
    if (pick.kind === "coberta" || pick.kind === "acima_do_autorizado") {
      used[pick.authorizationId] = (used[pick.authorizationId] ?? 0) + 1;
    }
    return { date, pick };
  });
}

/** Texto do aviso "Sem cobertura" (doc 52 T8 e T16). */
export function uncoveredMessage(
  results: { date: string; pick: AuthorizationPick }[],
  specialty: InsuranceSpecialty | null,
): { title: string; text: string; uncoveredDates: string[]; coveredCount: number } | null {
  // "escolher" não é falta de cobertura: a tela pede a escolha da senha antes.
  const uncovered = results.filter((r) => r.pick.kind !== "coberta" && r.pick.kind !== "escolher");
  if (uncovered.length === 0) return null;
  const coveredCount = results.filter((r) => r.pick.kind === "coberta").length;
  const terapia = specialtyLabel(specialty);
  const first = results.find(
    (r) => r.pick.kind === "coberta" || r.pick.kind === "acima_do_autorizado",
  );
  const anyAuth = results.some((r) => r.pick.kind !== "sem_autorizacao");
  // (com "escolher" a tela já mostrou as opções; aqui só contam as sem cobertura)
  if (!anyAuth) {
    return {
      title: "Esta criança não tem liberação do plano cadastrada",
      text: `Não há autorização de ${terapia} válida para ${uncovered.length === 1 ? "esta sessão" : `estas ${uncovered.length} sessões`}. O que fazer?`,
      uncoveredDates: uncovered.map((u) => u.date),
      coveredCount,
    };
  }
  const expired = uncovered.find((u) => u.pick.kind === "fora_da_validade");
  const authorized =
    first && (first.pick.kind === "coberta" || first.pick.kind === "acima_do_autorizado")
      ? first.pick.authorized
      : null;
  const parts: string[] = [];
  if (authorized != null) parts.push(`O plano liberou ${authorized} sessões de ${terapia}.`);
  if (expired && expired.pick.kind === "fora_da_validade") {
    parts.push(`A liberação vale até ${formatDateBR(expired.pick.lastValidUntil)}.`);
  }
  parts.push(
    uncovered.length === 1
      ? "1 sessão fica sem cobertura. O que fazer com ela?"
      : `${uncovered.length} sessões ficam sem cobertura. O que fazer com elas?`,
  );
  return {
    title:
      uncovered.length === results.length && results.length === 1
        ? "Sem cobertura"
        : "A liberação do plano não cobre todas as sessões",
    text: parts.join(" "),
    uncoveredDates: uncovered.map((u) => u.date),
    coveredCount,
  };
}

// ─── Alertas do "Hoje" (F1-07) ───────────────────────────────────────────────

export interface StoredAlertRow {
  id: string;
  authorization_id: string;
  patient_id: string;
  kind: "vence_30" | "vence_15" | "vence_7" | "saldo_esgotado";
  due_date: string;
  resolved_at: string | null;
}

export interface UnlinkedDoneSession {
  sessionId: string;
  patientId: string;
  specialty: InsuranceSpecialty | null;
  date: string;
}

const MILESTONE_ORDER: Record<string, number> = { vence_30: 1, vence_15: 2, vence_7: 3 };

/**
 * Junta as tarefas do job com o que se calcula na hora, SEM GRAVAR NADA e sem
 * duplicar: no máximo um alerta de vencimento e um de saldo por senha, e um
 * por sessão realizada sem senha. Chamar duas vezes devolve a mesma lista.
 */
export function buildInsuranceAlerts(input: {
  stored: StoredAlertRow[];
  balances: AuthorizationBalance[];
  unlinkedDone: UnlinkedDoneSession[];
  patientNames: Record<string, string>;
  today?: string;
}): InsuranceAlert[] {
  const today = input.today ?? todayISODate();
  const byKey = new Map<string, InsuranceAlert>();
  const balanceById = new Map(input.balances.map((b) => [b.authorizationId, b]));
  const name = (id: string) => input.patientNames[id] ?? "Criança";

  const current = (b: AuthorizationBalance | undefined) =>
    !!b && !b.renewedBy && ["ativa", "vencendo", "renovacao_em_andamento"].includes(b.status);

  // 1. Tarefas do job (abertas), uma por senha e tipo; vence_* fica só o marco mais recente.
  for (const row of input.stored) {
    if (row.resolved_at) continue;
    const b = balanceById.get(row.authorization_id);
    if (!current(b)) continue;
    const group = row.kind === "saldo_esgotado" ? "saldo" : "vence";
    const key = `${group}:${row.authorization_id}`;
    const prev = byKey.get(key);
    if (
      prev &&
      group === "vence" &&
      (MILESTONE_ORDER[prev.kind] ?? 0) >= (MILESTONE_ORDER[row.kind] ?? 0)
    )
      continue;
    byKey.set(key, makeAlert(row.kind, key, row.id, b!, name(row.patient_id), today));
  }

  // 2. Calculados na hora (sem gravar): vencimento <= 15 dias ou vencida,
  //    saldo esgotado e saldo menor que as agendadas das próximas 2 semanas.
  for (const b of input.balances) {
    if (!current(b)) continue;
    const days = daysBetween(today, b.validUntil);
    const vKey = `vence:${b.authorizationId}`;
    if (!byKey.has(vKey)) {
      if (days < 0) byKey.set(vKey, makeAlert("vencida", vKey, null, b, name(b.patientId), today));
      else if (days <= 15)
        byKey.set(vKey, makeAlert(alertMilestone(days)!, vKey, null, b, name(b.patientId), today));
    }
    const sKey = `saldo:${b.authorizationId}`;
    if (!byKey.has(sKey) && days >= 0) {
      if (b.sessionsRemaining <= 0) {
        byKey.set(sKey, makeAlert("saldo_esgotado", sKey, null, b, name(b.patientId), today));
      } else if (b.sessionsRemaining < b.sessionsScheduled14d) {
        byKey.set(sKey, makeAlert("saldo_insuficiente", sKey, null, b, name(b.patientId), today));
      }
    }
  }

  // 3. Sessão realizada sem senha, numa clínica com senhas ativas (V05).
  const hasActive = input.balances.some((b) => current(b) && daysBetween(today, b.validUntil) >= 0);
  if (hasActive) {
    for (const s of input.unlinkedDone) {
      const key = `sessao:${s.sessionId}`;
      byKey.set(key, {
        key,
        kind: "sessao_sem_autorizacao",
        storedId: null,
        authorizationId: null,
        sessionId: s.sessionId,
        patientId: s.patientId,
        patientName: name(s.patientId),
        specialty: s.specialty,
        title: `${name(s.patientId)}: sessão de ${specialtyLabel(s.specialty)} sem autorização`,
        detail: `A sessão de ${formatDateBR(s.date)} foi realizada sem autorização ligada. O plano pode recusar.`,
        action: "ligar_autorizacao",
        actionLabel: "Ligar autorização",
        severity: "atencao",
        dueDate: null,
      });
    }
  }

  const rank = (a: InsuranceAlert) => (a.severity === "urgente" ? 0 : 1);
  return [...byKey.values()].sort(
    (a, b) =>
      rank(a) - rank(b) ||
      (a.dueDate ?? "9999").localeCompare(b.dueDate ?? "9999") ||
      a.key.localeCompare(b.key),
  );
}

function makeAlert(
  kind: InsuranceAlertKind,
  key: string,
  storedId: string | null,
  b: AuthorizationBalance,
  patientName: string,
  today: string,
): InsuranceAlert {
  const terapia = specialtyLabel(b.specialty);
  const days = daysBetween(today, b.validUntil);
  let title: string;
  let detail: string;
  let severity: InsuranceAlert["severity"] = "atencao";
  switch (kind) {
    case "vencida":
      title = `${patientName}: autorização de ${terapia} vencida`;
      detail = `Venceu em ${formatDateBR(b.validUntil)}. Sessões depois dessa data podem ser recusadas pelo plano.`;
      severity = "urgente";
      break;
    case "saldo_esgotado":
      title = `${patientName}: sessões de ${terapia} acabaram`;
      detail =
        b.sessionsOver > 0
          ? `As ${b.sessionsAuthorized} sessões liberadas foram usadas e ${b.sessionsOver} passou do autorizado.`
          : `As ${b.sessionsAuthorized} sessões liberadas foram usadas.`;
      severity = "urgente";
      break;
    case "saldo_insuficiente":
      title = `${patientName}: faltam sessões de ${terapia}`;
      detail = `Restam ${b.sessionsRemaining} e há ${b.sessionsScheduled14d} marcadas nas próximas 2 semanas.`;
      break;
    default: {
      title = `${patientName}: autorização de ${terapia} ${days === 0 ? "vence hoje" : days === 1 ? "vence amanhã" : `vence em ${days} dias`}`;
      detail = `Válida até ${formatDateBR(b.validUntil)}. ${formatSaldo(b.sessionsRemaining, b.sessionsAuthorized)}.`;
      severity = days <= 7 ? "urgente" : "atencao";
    }
  }
  return {
    key,
    kind,
    storedId,
    authorizationId: b.authorizationId,
    sessionId: null,
    patientId: b.patientId,
    patientName,
    specialty: b.specialty,
    title,
    detail,
    action: "renovar",
    actionLabel: "Renovar",
    severity,
    dueDate: b.validUntil,
  };
}

/** Linha de v_authorization_balance (snake_case) -> tipo da tela. */
export function mapBalanceRow(
  r: Record<string, unknown>,
  password?: string | null,
  access: PasswordAccess = "nenhum",
): AuthorizationBalance {
  return {
    authorizationId: String(r.authorization_id),
    patientId: String(r.patient_id),
    specialty: (r.specialty as InsuranceSpecialty | null) ?? null,
    insurancePlan: String(r.insurance_plan ?? ""),
    validFrom: String(r.valid_from),
    validUntil: String(r.valid_until),
    status: String(r.status),
    renewalOf: (r.renewal_of as string | null) ?? null,
    renewedBy: (r.renewed_by as string | null) ?? null,
    sessionsAuthorized: Number(r.sessions_authorized ?? 0),
    sessionsDone: Number(r.sessions_done ?? 0),
    sessionsRemaining: Number(r.sessions_remaining ?? 0),
    sessionsOver: Number(r.sessions_over ?? 0),
    sessionsScheduled: Number(r.sessions_scheduled ?? 0),
    sessionsScheduled14d: Number(r.sessions_scheduled_14d ?? 0),
    remainingAfterScheduled: Number(r.remaining_after_scheduled ?? 0),
    daysToExpiry: Number(r.days_to_expiry ?? 0),
    situation: (r.situation as AuthorizationBalance["situation"]) ?? "normal",
    legacyDivergent: Boolean(r.legacy_divergent),
    passwordMasked: access === "nenhum" ? null : maskPassword(password),
    hasPassword: !!password,
    canRevealPassword: access === "revelar" && !!password,
  };
}

// ─── R4-D2 · Renovação, particular e erros sem texto do banco ────────────────

/**
 * Renovação (REVISAO-CONVENIOS P1-3): a senha anterior NÃO é encerrada. Só
 * passam para a nova as agendadas que a anterior já não cobre (fora da
 * validade dela ou acima do autorizado) e que caem no período da nova.
 * As que ainda cabiam na anterior continuam nela, cobertas.
 */
export function sessionsToMoveOnRenewal(
  sessions: { sessionId: string; date: string; status: string; coverage: string }[],
  validFrom: string,
  validUntil: string,
): string[] {
  return sessions
    .filter(
      (s) =>
        s.status === "agendada" &&
        (s.coverage === "fora_da_validade" || s.coverage === "acima_do_autorizado") &&
        s.date >= validFrom &&
        s.date <= validUntil,
    )
    .map((s) => s.sessionId);
}

/**
 * Vaga da própria sessão: se ela já está agendada nesta senha (hoje ou depois),
 * ela já foi descontada nas agendadas e não pode contar contra si mesma.
 */
export function ownSlot(
  session: {
    status: string;
    date: string;
    authorizationId: string | null;
    coverageStatus?: string | null;
  },
  authorizationId: string,
  today: string,
): number {
  return session.authorizationId === authorizationId &&
    session.status === "agendada" &&
    session.coverageStatus !== "particular" &&
    session.date >= today
    ? -1
    : 0;
}

export const PRIVATE_AGREEMENT_CHANNELS = [
  "presencial_assinado",
  "app_familia",
  "mensagem_escrita",
  "telefone",
] as const;

const PRIVATE_ERRORS: Record<string, string> = {
  d2_plano_cobre: "O plano cobre esta sessão. Cobrar particular de sessão coberta não é permitido.",
  d2_responsavel:
    "Só o responsável financeiro cadastrado na ficha da criança pode aceitar o particular.",
  d2_aceite_depois_da_sessao: "O aceite precisa ser anterior ao início da sessão.",
  d2_aceite_futuro: "A data do aceite não pode estar no futuro.",
  d2_sessao_nao_agendada: "Só sessões ainda agendadas podem virar particular.",
  d2_motivo: "Escreva o motivo (de 3 a 300 caracteres).",
  d2_papel: "Só a coordenação e a recepção registram o aceite do particular.",
  d2_sessao: "Sessão não encontrada nesta clínica.",
  d2_particular_sem_aceite: "Para marcar como particular, registre antes o aceite do responsável.",
  d2_particular_com_senha: "Sessão particular não usa a autorização do plano.",
};

/**
 * Tradução dos códigos do banco para a tela. Qualquer outra coisa vira a
 * mensagem genérica: o texto do Postgres nunca chega cru ao usuário.
 */
export function insuranceErrorMessage(
  error: { message?: string | null } | null | undefined,
  fallback = "Não conseguimos concluir agora. Nada foi alterado. Tente de novo.",
): string {
  const code = (error?.message ?? "").trim();
  return PRIVATE_ERRORS[code] ?? fallback;
}
