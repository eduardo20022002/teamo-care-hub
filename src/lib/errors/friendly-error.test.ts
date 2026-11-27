import { test } from "vitest";
import assert from "node:assert/strict";
import {
  agendaFormProblem,
  friendlyAgendaError,
  friendlyAuthError,
  friendlyDataError,
  friendlyFormIssue,
} from "./friendly-error.ts";

// Garante que nenhum texto técnico/cru do servidor chegue à tela.
function assertNoRawText(message: string): void {
  assert.doesNotMatch(
    message,
    /violates|constraint|row-level|jwt|PGRST|supabase|postgres|fetch|null value|status/i,
  );
  assert.doesNotMatch(message, /Não foi possível concluir/);
}

// ─── Auth ─────────────────────────────────────────────────────────────────────

test("auth: e-mail não confirmado por code (400 do login)", () => {
  const r = friendlyAuthError(
    {
      name: "AuthApiError",
      status: 400,
      code: "email_not_confirmed",
      message: "Email not confirmed",
    },
    "sign_in",
  );
  assert.equal(r.kind, "email_not_confirmed");
  assert.match(r.message, /ainda não foi confirmado/);
  assert.match(r.message, /código de 6 dígitos/);
  assert.match(r.message, /spam/);
});

test("auth: e-mail não confirmado só pela mensagem (sem code)", () => {
  const r = friendlyAuthError({ status: 400, message: "Email not confirmed" }, "sign_in");
  assert.equal(r.kind, "email_not_confirmed");
});

test("auth: credenciais inválidas não revelam se o e-mail existe", () => {
  const wrong = friendlyAuthError(
    { status: 400, code: "invalid_credentials", message: "Invalid login credentials" },
    "sign_in",
  );
  const missing = friendlyAuthError(
    { status: 404, code: "user_not_found", message: "User not found" },
    "sign_in",
  );
  assert.equal(wrong.kind, "invalid_credentials");
  assert.equal(wrong.message, missing.message);
  assert.match(wrong.message, /E-mail ou senha incorretos/);
  assert.match(wrong.message, /Esqueci minha senha/);
  assert.doesNotMatch(wrong.message, /não existe|não encontrad|não cadastrad/i);
});

test("auth: credenciais inválidas pela mensagem (sem code)", () => {
  const r = friendlyAuthError({ message: "Invalid login credentials" }, "sign_in");
  assert.equal(r.kind, "invalid_credentials");
});

test("auth: limite de tentativas com e sem segundos", () => {
  const generic = friendlyAuthError({
    status: 429,
    code: "over_request_rate_limit",
    message: "Request rate limit reached",
  });
  assert.equal(generic.kind, "rate_limit");
  assert.match(generic.message, /Muitas tentativas seguidas\. Aguarde alguns minutos/);
  assert.equal(generic.retryAfterSeconds, 60);

  const withSeconds = friendlyAuthError({
    status: 429,
    message: "For security purposes, you can only request this after 37 seconds.",
  });
  assert.equal(withSeconds.kind, "rate_limit");
  assert.equal(withSeconds.retryAfterSeconds, 37);
  assert.match(withSeconds.message, /37 segundos/);

  const onlyStatus = friendlyAuthError({ status: 429, message: "" });
  assert.equal(onlyStatus.kind, "rate_limit");
});

test("auth: limite de envio de e-mail", () => {
  const r = friendlyAuthError(
    { status: 429, code: "over_email_send_rate_limit", message: "Email rate limit exceeded" },
    "resend",
  );
  assert.equal(r.kind, "email_rate_limit");
  assert.match(r.message, /spam/);
});

test("auth: sem internet (Failed to fetch / AuthRetryableFetchError / TypeError)", () => {
  for (const err of [
    new TypeError("Failed to fetch"),
    { name: "AuthRetryableFetchError", status: 0, message: "{}" },
    new TypeError("Load failed"),
    "NetworkError when attempting to fetch resource.",
  ]) {
    const r = friendlyAuthError(err);
    assert.equal(r.kind, "network");
    assert.equal(r.message, "Sem conexão com a internet. Verifique sua rede e tente de novo.");
  }
});

test("auth: 5xx e erro desconhecido", () => {
  assert.equal(
    friendlyAuthError({ name: "AuthApiError", status: 500, message: "Database error" }).kind,
    "server_unavailable",
  );
  assert.equal(
    friendlyAuthError({ name: "AuthRetryableFetchError", status: 503, message: "x" }).kind,
    "server_unavailable",
  );
  const unknown = friendlyAuthError({
    status: 400,
    code: "something_new",
    message: "Something weird",
  });
  assert.equal(unknown.kind, "unknown");
  assert.match(unknown.message, /Algo deu errado do nosso lado/);
  assert.doesNotMatch(unknown.message, /Something weird/);
  assert.equal(friendlyAuthError(undefined).kind, "unknown");
  assert.equal(friendlyAuthError(null).kind, "unknown");
});

test("auth: cadastro, senha e código", () => {
  assert.equal(
    friendlyAuthError(
      { code: "user_already_exists", message: "User already registered" },
      "sign_up",
    ).kind,
    "email_exists",
  );
  assert.equal(
    friendlyAuthError({ code: "email_exists", message: "x" }, "sign_up").kind,
    "email_exists",
  );
  assert.equal(
    friendlyAuthError({ code: "weak_password", message: "x", reasons: ["length"] }).kind,
    "weak_password",
  );
  assert.equal(
    friendlyAuthError({ code: "weak_password", message: "x", reasons: ["pwned"] }).kind,
    "pwned_password",
  );
  assert.equal(
    friendlyAuthError({ code: "same_password", message: "x" }, "update_password").kind,
    "same_password",
  );
  const otp = friendlyAuthError(
    { code: "otp_expired", message: "Token has expired or is invalid" },
    "verify_otp",
  );
  assert.equal(otp.kind, "otp_invalid");
  assert.match(otp.message, /Reenviar código/);
  assert.equal(
    friendlyAuthError({ message: "Token has expired or is invalid" }, "verify_otp").kind,
    "otp_invalid",
  );
  assert.equal(
    friendlyAuthError({ code: "user_banned", message: "x" }, "sign_up").kind,
    "user_banned",
  );
  assert.equal(
    friendlyAuthError({ code: "mfa_verification_failed", message: "x" }, "mfa").kind,
    "mfa",
  );
  assert.equal(
    friendlyAuthError({ code: "mfa_factor_not_found", message: "x" }, "mfa").kind,
    "mfa",
  );
  const expiredReset = friendlyAuthError(
    { code: "session_not_found", message: "x" },
    "update_password",
  );
  assert.match(expiredReset.message, /Esqueci minha senha/);
});

test("auth: nenhuma mensagem expõe texto cru do servidor", () => {
  const samples: unknown[] = [
    { code: "email_not_confirmed", message: "Email not confirmed" },
    { code: "invalid_credentials", message: "Invalid login credentials" },
    { code: "over_request_rate_limit", message: "Request rate limit reached" },
    { status: 500, message: "Database error querying schema" },
    new TypeError("Failed to fetch"),
    { code: "bad_jwt", message: "invalid JWT: unable to parse or verify signature" },
  ];
  for (const s of samples) assertNoRawText(friendlyAuthError(s).message);
});

// ─── Agenda / PostgREST ───────────────────────────────────────────────────────

test("agenda: check_violation do tipo (agenda_events_type_check)", () => {
  const r = friendlyAgendaError({
    code: "23514",
    message:
      'new row for relation "agenda_events" violates check constraint "agenda_events_type_check"',
    details: "Failing row contains (...)",
    hint: null,
  });
  assert.equal(r.kind, "invalid_type");
  assert.equal(
    r.message,
    "Esse tipo de compromisso não pode ser salvo agora. Atualize a página e tente de novo.",
  );
});

test("agenda: unique, FK, not null, formato inválido", () => {
  assert.equal(
    friendlyAgendaError({ code: "23505", message: "duplicate key value" }).kind,
    "duplicate",
  );
  assert.equal(
    friendlyAgendaError({ code: "23503", message: "violates foreign key constraint" }).kind,
    "related_missing",
  );
  assert.equal(
    friendlyAgendaError({ code: "23502", message: "null value in column" }).kind,
    "missing_value",
  );
  assert.equal(
    friendlyAgendaError({ code: "22007", message: "invalid input syntax for type timestamp" }).kind,
    "invalid_value",
  );
  assert.equal(
    friendlyAgendaError({ code: "23514", message: 'violates check constraint "x_end_check"' }).kind,
    "invalid_value",
  );
});

test("agenda: RLS / sem permissão", () => {
  const r = friendlyAgendaError({
    code: "42501",
    message: 'new row violates row-level security policy for table "agenda_events"',
  });
  assert.equal(r.kind, "permission");
  assert.match(r.message, /Você não tem permissão para alterar este compromisso/);
  assert.equal(
    friendlyAgendaError({ code: "", message: "new row violates row-level security policy" }).kind,
    "permission",
  );
});

test("agenda: sessão expirada (PGRST301/PGRST303/JWT expired)", () => {
  for (const err of [
    { code: "PGRST301", message: "JWSError" },
    { code: "PGRST303", message: "JWT expired" },
    { code: "", message: "JWT expired" },
  ]) {
    const r = friendlyAgendaError(err);
    assert.equal(r.kind, "session_expired");
    assert.equal(r.message, "Sua sessão expirou. Entre de novo para continuar.");
  }
});

test("agenda: Premium, não encontrado, rede e fallback", () => {
  assert.equal(
    friendlyAgendaError({
      code: "P0001",
      message: "PREMIUM_REQUIRED: sessões recorrentes exigem o plano Premium do terapeuta.",
    }).kind,
    "premium_required",
  );
  assert.equal(
    friendlyAgendaError({ code: "PGRST116", message: "JSON object requested" }).kind,
    "not_found",
  );
  assert.equal(
    friendlyAgendaError({ code: "", message: "TypeError: Failed to fetch" }).kind,
    "network",
  );
  const unknown = friendlyAgendaError({ code: "XX000", message: "internal error" });
  assert.equal(unknown.kind, "unknown");
  assert.match(unknown.message, /Ajuda/);
  assert.equal(friendlyAgendaError("insert returned no rows").kind, "unknown");
});

test("dados: texto genérico (fora da agenda) não fala de compromisso", () => {
  const r = friendlyDataError({ code: "42501", message: "row-level security" });
  assert.equal(r.kind, "permission");
  assert.doesNotMatch(r.message, /compromisso/);
});

test("agenda: nenhuma mensagem expõe texto cru do servidor", () => {
  const samples: unknown[] = [
    { code: "23514", message: 'violates check constraint "agenda_events_type_check"' },
    { code: "23505", message: "duplicate key value violates unique constraint" },
    { code: "23503", message: "violates foreign key constraint" },
    { code: "42501", message: "new row violates row-level security policy" },
    { code: "PGRST301", message: "JWT expired" },
    { code: "XX000", message: "internal error" },
  ];
  for (const s of samples) assertNoRawText(friendlyAgendaError(s).message);
});

// ─── Formulário da agenda ─────────────────────────────────────────────────────

test("form: campos em branco dizem o campo e como corrigir", () => {
  assert.match(
    agendaFormProblem({ title: "", date: "2026-12-01", startTime: "10:00" }) ?? "",
    /título/,
  );
  assert.match(
    agendaFormProblem({ title: "ABA", date: "", startTime: "10:00" }) ?? "",
    /Falta a data.*"Data"/,
  );
  assert.match(
    agendaFormProblem({ title: "ABA", date: "2026-12-01", startTime: "" }) ?? "",
    /Falta a hora.*"Hora"/,
  );
  assert.match(agendaFormProblem({ hasChild: false, title: "ABA" }) ?? "", /Criança/);
  assert.equal(agendaFormProblem({ title: "ABA", date: "2026-12-01", startTime: "10:00" }), null);
  // Campos não informados são ignorados (ex.: formulário do terapeuta não tem título).
  assert.equal(agendaFormProblem({ date: "2026-12-01", startTime: "10:00" }), null);
});

test("form: hora final antes (ou igual) à de início", () => {
  const msg = agendaFormProblem({
    title: "ABA",
    date: "2026-12-01",
    startTime: "14:00",
    endTime: "13:30",
  });
  assert.match(msg ?? "", /hora final precisa ser depois da hora de início \(14:00\)/);
  assert.match(msg ?? "", /"Hora final"/);
  assert.notEqual(
    agendaFormProblem({ title: "ABA", date: "2026-12-01", startTime: "14:00", endTime: "14:00" }),
    null,
  );
  assert.equal(
    agendaFormProblem({ title: "ABA", date: "2026-12-01", startTime: "14:00", endTime: "15:00" }),
    null,
  );
  assert.equal(
    agendaFormProblem({ title: "ABA", date: "2026-12-01", startTime: "14:00", endTime: "" }),
    null,
  );
});

test("form: mensagens técnicas do Zod viram texto simples", () => {
  assert.equal(
    friendlyFormIssue("Informe o nome do medicamento."),
    "Informe o nome do medicamento.",
  );
  assert.doesNotMatch(friendlyFormIssue("Required"), /Required/);
  assert.doesNotMatch(friendlyFormIssue("Expected number, received nan"), /Expected/);
  assert.doesNotMatch(friendlyFormIssue("type_data inconsistente com type."), /type_data/);
  assert.match(friendlyFormIssue("Hora inválida (HH:MM)."), /horário/);
  assert.match(friendlyFormIssue(undefined), /Confira os campos/);
});

test("auth: no login, conta bloqueada mostra a mesma mensagem de senha errada", () => {
  const wrong = friendlyAuthError(
    { status: 400, code: "invalid_credentials", message: "Invalid login credentials" },
    "sign_in",
  );
  const banned = friendlyAuthError(
    { status: 400, code: "user_banned", message: "User is banned" },
    "sign_in",
  );
  assert.equal(banned.kind, "invalid_credentials");
  assert.equal(banned.message, wrong.message);
  assert.doesNotMatch(banned.message, /bloquead/i);
});

test("auth: fora do login, conta bloqueada continua explicando o bloqueio", () => {
  const r = friendlyAuthError(
    { status: 400, code: "user_banned", message: "User is banned" },
    "sign_up",
  );
  assert.equal(r.kind, "user_banned");
});
