/**
 * Mensagens de erro amigáveis (PT-BR) para Supabase Auth e PostgREST/Postgres.
 *
 * Regras:
 * - Cada mensagem diz a CAUSA e O QUE FAZER, em linguagem simples e neutra em gênero.
 * - Nunca devolve a mensagem crua do servidor nem detalhes técnicos.
 * - No login, não revela se um e-mail tem conta (evita enumeração de usuários).
 *
 * Módulo PURO: não importa nada (nem alias "@/"), para rodar com `node --test`.
 */

export const SUPPORT_EMAIL = "suporte@teamotech.online";

export type FriendlyErrorKind =
  | "email_not_confirmed"
  | "invalid_credentials"
  | "email_exists"
  | "email_invalid"
  | "weak_password"
  | "pwned_password"
  | "same_password"
  | "otp_invalid"
  | "user_banned"
  | "signup_disabled"
  | "mfa"
  | "rate_limit"
  | "email_rate_limit"
  | "network"
  | "timeout"
  | "server_unavailable"
  | "session_expired"
  | "permission"
  | "not_found"
  | "duplicate"
  | "related_missing"
  | "invalid_type"
  | "invalid_value"
  | "missing_value"
  | "premium_required"
  | "unknown";

export interface FriendlyError {
  kind: FriendlyErrorKind;
  /** Texto pronto para mostrar na tela (toast/alerta). */
  message: string;
  /** Segundos de espera sugeridos (só em limites de tentativas). */
  retryAfterSeconds?: number;
}

/** Onde o erro aconteceu: muda o "o que fazer" de algumas mensagens. */
export type AuthErrorContext =
  | "sign_in"
  | "sign_up"
  | "verify_otp"
  | "resend"
  | "password_reset"
  | "update_password"
  | "mfa";

interface ErrorShape {
  code: string;
  message: string;
  status: number | undefined;
  name: string;
  reasons: string[];
}

function readShape(error: unknown): ErrorShape {
  if (typeof error === "string") {
    return { code: "", message: error, status: undefined, name: "", reasons: [] };
  }
  if (!error || typeof error !== "object") {
    return { code: "", message: "", status: undefined, name: "", reasons: [] };
  }
  const e = error as Record<string, unknown>;
  const status = typeof e.status === "number" ? e.status : undefined;
  const reasons = Array.isArray(e.reasons)
    ? e.reasons.filter((r): r is string => typeof r === "string")
    : [];
  return {
    code: typeof e.code === "string" ? e.code : "",
    message: typeof e.message === "string" ? e.message : "",
    status,
    name: typeof e.name === "string" ? e.name : "",
    reasons,
  };
}

const NETWORK_RE =
  /failed to fetch|networkerror|network error|network request failed|load failed|fetch failed|err_internet_disconnected|err_network/i;

function isNetworkError(s: ErrorShape): boolean {
  if (NETWORK_RE.test(s.message)) return true;
  // supabase-js: falha de rede vira AuthRetryableFetchError com status 0.
  if (s.name === "AuthRetryableFetchError" && (s.status === 0 || s.status === undefined)) {
    return true;
  }
  return false;
}

function parseSeconds(message: string): number | undefined {
  const match = message.match(/(\d+)\s*(?:seconds?|segundos?|s\b)/i);
  if (!match) return undefined;
  const n = parseInt(match[1] ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

// ─── Textos compartilhados ────────────────────────────────────────────────────

const MSG = {
  network: "Sem conexão com a internet. Verifique sua rede e tente de novo.",
  timeout:
    "O servidor demorou para responder. Verifique sua internet e tente de novo em instantes.",
  serverUnavailable:
    "Nosso sistema está fora do ar por alguns instantes. Tente de novo em alguns minutos.",
  sessionExpired: "Sua sessão expirou. Entre de novo para continuar.",
  rateLimit: "Muitas tentativas seguidas. Aguarde alguns minutos e tente de novo.",
  rateLimitSeconds: (n: number) =>
    `Muitas tentativas seguidas. Aguarde ${n} segundos e tente de novo.`,
  emailRateLimit:
    "Já enviamos vários e-mails em pouco tempo. Aguarde alguns minutos antes de pedir outro e confira também a caixa de spam.",
  unknownAuth: `Algo deu errado do nosso lado. Tente de novo em instantes. Se continuar, escreva para ${SUPPORT_EMAIL}.`,
  unknownApp:
    "Algo deu errado do nosso lado. Tente de novo em instantes. Se continuar, fale com a gente pela página Ajuda, no menu.",
} as const;

// ─── Supabase Auth ────────────────────────────────────────────────────────────

function authByCode(code: string, s: ErrorShape, ctx: AuthErrorContext): FriendlyError | null {
  switch (code) {
    case "email_not_confirmed":
    case "provider_email_needs_verification":
      return {
        kind: "email_not_confirmed",
        message:
          "Seu e-mail ainda não foi confirmado. Abra o e-mail que enviamos e digite o código de 6 dígitos. Não chegou? Veja o spam ou peça um novo código.",
      };
    case "invalid_credentials":
      return {
        kind: "invalid_credentials",
        message:
          'E-mail ou senha incorretos. Confira e tente de novo, ou use "Esqueci minha senha".',
      };
    case "user_not_found":
      // Mesmo texto de credenciais inválidas: não revela se o e-mail tem conta.
      return {
        kind: "invalid_credentials",
        message:
          ctx === "sign_in"
            ? 'E-mail ou senha incorretos. Confira e tente de novo, ou use "Esqueci minha senha".'
            : "Não conseguimos concluir com esses dados. Confira o e-mail digitado e tente de novo.",
      };
    case "user_already_exists":
    case "email_exists":
    case "identity_already_exists":
      return {
        kind: "email_exists",
        message:
          'Este e-mail já tem cadastro. Entre com sua senha ou use "Esqueci minha senha" para criar uma nova.',
      };
    case "email_address_invalid":
      return {
        kind: "email_invalid",
        message:
          "Esse e-mail não parece válido. Confira se está escrito certo (ex.: nome@email.com).",
      };
    case "email_address_not_authorized":
      return {
        kind: "email_invalid",
        message: `Não conseguimos enviar e-mail para esse endereço agora. Tente outro e-mail ou escreva para ${SUPPORT_EMAIL}.`,
      };
    case "weak_password":
      if (s.reasons.includes("pwned") || /pwned|leak|breach/i.test(s.message)) {
        return {
          kind: "pwned_password",
          message:
            "Essa senha já apareceu em vazamentos de dados na internet. Escolha outra, que você não use em outros sites.",
        };
      }
      return {
        kind: "weak_password",
        message:
          "Essa senha é fácil de adivinhar. Use pelo menos 8 caracteres, com letras, números e um símbolo.",
      };
    case "same_password":
      return {
        kind: "same_password",
        message: "A nova senha precisa ser diferente da senha atual. Escolha outra.",
      };
    case "otp_expired":
      return {
        kind: "otp_invalid",
        message:
          'Esse código não funcionou: ele pode ter expirado ou ter algum número errado. Confira os 6 dígitos ou toque em "Reenviar código" para receber um novo.',
      };
    case "user_banned":
      // No login, conta bloqueada mostra o MESMO texto de senha errada (pedido da
      // Segurança): não confirma a quem tenta adivinhar que o e-mail tem conta.
      if (ctx === "sign_in") {
        return {
          kind: "invalid_credentials",
          message:
            'E-mail ou senha incorretos. Confira e tente de novo, ou use "Esqueci minha senha".',
        };
      }
      return {
        kind: "user_banned",
        message: `Esta conta está bloqueada no momento. Para entender o motivo, escreva para ${SUPPORT_EMAIL}.`,
      };
    case "signup_disabled":
    case "email_provider_disabled":
      return {
        kind: "signup_disabled",
        message: "Os cadastros estão pausados por alguns instantes. Tente de novo mais tarde.",
      };
    case "over_request_rate_limit":
    case "over_sms_send_rate_limit": {
      const n = parseSeconds(s.message);
      return {
        kind: "rate_limit",
        message: n ? MSG.rateLimitSeconds(n) : MSG.rateLimit,
        retryAfterSeconds: n ?? 60,
      };
    }
    case "over_email_send_rate_limit": {
      const n = parseSeconds(s.message);
      return {
        kind: "email_rate_limit",
        message: n
          ? `Já enviamos vários e-mails em pouco tempo. Aguarde ${n} segundos antes de pedir outro e confira também a caixa de spam.`
          : MSG.emailRateLimit,
        retryAfterSeconds: n ?? 60,
      };
    }
    case "session_expired":
    case "session_not_found":
    case "refresh_token_not_found":
    case "refresh_token_already_used":
    case "bad_jwt":
    case "no_authorization":
    case "reauthentication_needed":
      if (ctx === "update_password") {
        return {
          kind: "session_expired",
          message:
            'O link para criar uma nova senha expirou. Peça um novo em "Esqueci minha senha".',
        };
      }
      return { kind: "session_expired", message: MSG.sessionExpired };
    case "request_timeout":
    case "hook_timeout":
    case "hook_timeout_after_retry":
      return { kind: "timeout", message: MSG.timeout };
    case "mfa_verification_failed":
    case "mfa_verification_rejected":
      return {
        kind: "mfa",
        message:
          "Código de verificação incorreto. Abra o aplicativo autenticador e digite o código que aparece agora.",
      };
    case "mfa_challenge_expired":
      return {
        kind: "mfa",
        message:
          "O tempo para digitar o código acabou. Tente de novo com o código novo do aplicativo autenticador.",
      };
    case "insufficient_aal":
      return {
        kind: "mfa",
        message: "Para continuar, digite o código do seu aplicativo autenticador.",
      };
    default:
      if (code.startsWith("mfa_") || code === "too_many_enrolled_mfa_factors") {
        return {
          kind: "mfa",
          message:
            "Não conseguimos concluir a verificação em duas etapas. Tente de novo em instantes.",
        };
      }
      return null;
  }
}

/** Fallback por trecho da mensagem (versões antigas do GoTrue não mandam `code`). */
function authByMessage(s: ErrorShape, ctx: AuthErrorContext): FriendlyError | null {
  const m = s.message.toLowerCase();
  if (!m) return null;
  if (m.includes("email not confirmed")) return authByCode("email_not_confirmed", s, ctx);
  if (m.includes("invalid login") || m.includes("invalid credentials")) {
    return authByCode("invalid_credentials", s, ctx);
  }
  if (m.includes("already registered") || m.includes("already exists")) {
    return authByCode("user_already_exists", s, ctx);
  }
  if (m.includes("new password should be different")) return authByCode("same_password", s, ctx);
  if (
    m.includes("pwned") ||
    m.includes("weak password") ||
    (m.includes("password") && m.includes("at least"))
  ) {
    return authByCode("weak_password", s, ctx);
  }
  if (
    m.includes("token has expired") ||
    m.includes("otp expired") ||
    m.includes("expired or is invalid") ||
    m.includes("invalid token") ||
    (m.includes("otp") && m.includes("invalid"))
  ) {
    return authByCode("otp_expired", s, ctx);
  }
  if (m.includes("signups not allowed") || m.includes("signup_disabled")) {
    return authByCode("signup_disabled", s, ctx);
  }
  if (m.includes("email address") && m.includes("invalid")) {
    return authByCode("email_address_invalid", s, ctx);
  }
  if (m.includes("user not found") || m.includes("no user found")) {
    return authByCode("user_not_found", s, ctx);
  }
  if (m.includes("email rate limit") || m.includes("over_email_send_rate_limit")) {
    return authByCode("over_email_send_rate_limit", s, ctx);
  }
  if (
    m.includes("rate limit") ||
    m.includes("for security purposes") ||
    m.includes("you can only request") ||
    m.includes("too many")
  ) {
    return authByCode("over_request_rate_limit", s, ctx);
  }
  if (m.includes("auth session missing") || m.includes("jwt expired")) {
    return authByCode("session_expired", s, ctx);
  }
  return null;
}

function byStatus(s: ErrorShape, unknownMessage: string): FriendlyError {
  if (isNetworkError(s)) return { kind: "network", message: MSG.network };
  if (s.status === 429) {
    const n = parseSeconds(s.message);
    return {
      kind: "rate_limit",
      message: n ? MSG.rateLimitSeconds(n) : MSG.rateLimit,
      retryAfterSeconds: n ?? 60,
    };
  }
  if (s.status === 408 || s.status === 504) return { kind: "timeout", message: MSG.timeout };
  if (s.status !== undefined && s.status >= 500) {
    return { kind: "server_unavailable", message: MSG.serverUnavailable };
  }
  return { kind: "unknown", message: unknownMessage };
}

/**
 * Converte um erro do Supabase Auth (AuthError, Error de rede ou string) em mensagem amigável.
 * Ordem: `error.code` → trecho de `error.message` → status HTTP / falha de rede → genérico.
 */
export function friendlyAuthError(
  error: unknown,
  ctx: AuthErrorContext = "sign_in",
): FriendlyError {
  const s = readShape(error);
  // Rede primeiro: sem conexão, qualquer outro texto confundiria.
  if (isNetworkError(s)) return { kind: "network", message: MSG.network };
  return (
    (s.code ? authByCode(s.code, s, ctx) : null) ??
    authByMessage(s, ctx) ??
    byStatus(s, MSG.unknownAuth)
  );
}

// ─── PostgREST / Postgres (dados) ─────────────────────────────────────────────

export interface DataErrorTexts {
  invalidType: string;
  duplicate: string;
  relatedMissing: string;
  permission: string;
  notFound: string;
  invalidValue: string;
  missingValue: string;
  premiumRequired: string;
}

export const GENERIC_DATA_TEXTS: DataErrorTexts = {
  invalidType: "Essa opção não pode ser salva agora. Atualize a página e tente de novo.",
  duplicate: "Essa informação já estava salva. Atualize a página para ver a versão mais recente.",
  relatedMissing:
    "Um item ligado a esta informação não foi encontrado. Atualize a página e tente de novo.",
  permission:
    "Você não tem permissão para fazer essa alteração. Se a informação foi criada por outra pessoa, peça para essa pessoa fazer a mudança.",
  notFound: "Não encontramos essa informação. Ela pode ter sido apagada. Atualize a página.",
  invalidValue:
    "Alguma data, hora ou número não está no formato certo. Confira os campos e tente de novo.",
  missingValue: "Falta preencher uma informação obrigatória. Confira os campos e tente de novo.",
  premiumRequired: "Esse recurso faz parte do plano Premium.",
};

export const AGENDA_DATA_TEXTS: DataErrorTexts = {
  invalidType:
    "Esse tipo de compromisso não pode ser salvo agora. Atualize a página e tente de novo.",
  duplicate: "Este compromisso já está salvo. Atualize a página para ver a agenda atualizada.",
  relatedMissing:
    "A criança ou o profissional escolhido não foi encontrado. Atualize a página, escolha de novo e salve.",
  permission:
    "Você não tem permissão para alterar este compromisso. Se ele foi criado por outra pessoa (por exemplo, pela equipe de terapia), peça para essa pessoa fazer a mudança.",
  notFound: "Não encontramos este compromisso. Ele pode ter sido apagado. Atualize a página.",
  invalidValue:
    "A data ou a hora do compromisso não está no formato certo. Confira esses campos e tente de novo.",
  missingValue:
    "Falta preencher uma informação obrigatória do compromisso. Confira o título, a data e a hora.",
  premiumRequired:
    'Repetir sessões faz parte do plano Premium. Para salvar agora, escolha "Não repete".',
};

const SESSION_EXPIRED_CODES = new Set(["PGRST301", "PGRST302", "PGRST303"]);
const SERVER_CODES = new Set(["PGRST000", "PGRST001", "PGRST002", "PGRST003", "57P01", "53300"]);

/**
 * Converte um erro do PostgREST/Postgres (PostgrestError, Error ou string) em mensagem amigável.
 * Passe `texts` para trocar o "assunto" das mensagens (ex.: AGENDA_DATA_TEXTS).
 */
export function friendlyDataError(
  error: unknown,
  texts: DataErrorTexts = GENERIC_DATA_TEXTS,
): FriendlyError {
  const s = readShape(error);
  const m = s.message.toLowerCase();
  if (isNetworkError(s)) return { kind: "network", message: MSG.network };

  if (SESSION_EXPIRED_CODES.has(s.code) || m.includes("jwt expired") || s.status === 401) {
    return { kind: "session_expired", message: MSG.sessionExpired };
  }
  if (s.code === "42501" || m.includes("row-level security") || s.status === 403) {
    return { kind: "permission", message: texts.permission };
  }
  if (m.includes("premium_required")) {
    return { kind: "premium_required", message: texts.premiumRequired };
  }
  switch (s.code) {
    case "23514":
      if (/_type_check|_kind_check|type_check/.test(m)) {
        return { kind: "invalid_type", message: texts.invalidType };
      }
      return { kind: "invalid_value", message: texts.invalidValue };
    case "23505":
      return { kind: "duplicate", message: texts.duplicate };
    case "23503":
      return { kind: "related_missing", message: texts.relatedMissing };
    case "23502":
      return { kind: "missing_value", message: texts.missingValue };
    case "22P02":
    case "22007":
    case "22008":
    case "22003":
    case "22001":
      return { kind: "invalid_value", message: texts.invalidValue };
    case "PGRST116":
      return { kind: "not_found", message: texts.notFound };
    case "57014":
      return { kind: "timeout", message: MSG.timeout };
    default:
      if (SERVER_CODES.has(s.code)) {
        return { kind: "server_unavailable", message: MSG.serverUnavailable };
      }
  }
  return byStatus(s, MSG.unknownApp);
}

/** Atalho para a agenda. */
export function friendlyAgendaError(error: unknown): FriendlyError {
  return friendlyDataError(error, AGENDA_DATA_TEXTS);
}

// ─── Validação do formulário da agenda ────────────────────────────────────────

export interface AgendaFormFields {
  title?: string;
  date?: string;
  startTime?: string;
  endTime?: string;
  /** false quando nenhuma criança foi escolhida */
  hasChild?: boolean;
}

function toMinutes(hhmm: string): number | null {
  const match = /^(\d{1,2}):(\d{2})/.exec(hhmm);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/**
 * Primeiro problema do formulário da agenda, dizendo o campo e como corrigir.
 * Devolve null quando os campos básicos estão ok. Campos não informados (undefined) são ignorados.
 */
export function agendaFormProblem(f: AgendaFormFields): string | null {
  if (f.hasChild === false) {
    return 'Escolha a criança deste compromisso no campo "Criança".';
  }
  if (f.title !== undefined && !f.title.trim()) {
    return 'Falta o título. Escreva um nome curto para o compromisso, por exemplo "Terapia ABA".';
  }
  if (f.date !== undefined && !f.date.trim()) {
    return 'Falta a data. Toque em "Data" e escolha o dia do compromisso.';
  }
  if (f.startTime !== undefined && !f.startTime.trim()) {
    return 'Falta a hora. Toque em "Hora" e escolha o horário de início.';
  }
  if (f.startTime && f.endTime && f.endTime.trim()) {
    const start = toMinutes(f.startTime);
    const end = toMinutes(f.endTime);
    if (start !== null && end !== null && end <= start) {
      return `A hora final precisa ser depois da hora de início (${f.startTime.slice(0, 5)}). Ajuste a "Hora final" ou deixe esse campo em branco.`;
    }
  }
  return null;
}

/** Mensagens padrão (em inglês) do Zod que não devem aparecer para a família. */
const ZOD_DEFAULT_RE =
  /^(required|invalid|expected|number must|string must|array must|too small|too big)\b/i;

/**
 * Traduz a mensagem de um problema de validação (Zod). Mensagens escritas em português no
 * schema passam; mensagens técnicas viram um texto genérico que orienta a pessoa.
 */
export function friendlyFormIssue(message: string | undefined): string {
  const fallback =
    "Falta preencher alguma informação deste compromisso. Confira os campos e tente de novo.";
  if (!message) return fallback;
  if (ZOD_DEFAULT_RE.test(message.trim())) return fallback;
  if (/hh:mm/i.test(message)) {
    return "Algum horário está incompleto. Confira as horas preenchidas (ex.: 08:00) e tente de novo.";
  }
  if (/type_data|inconsistente/i.test(message)) return fallback;
  return message;
}
