import { supabase } from "@/integrations/supabase/client";
import type { Session } from "@supabase/supabase-js";
import { logAuthEvent } from "./audit.service";
import { startSession, endSession } from "./session.service";
import { resetSessionId } from "@/lib/analytics";
import { friendlyAuthError, type AuthErrorContext } from "@/lib/errors/friendly-error";

export interface AuthResult {
  ok: boolean;
  error?: string;
  /** true quando o Supabase exige confirmação de e-mail antes de criar sessão */
  needsConfirmation?: boolean;
  /** segundos de espera quando o erro é rate limit — para a UI travar o botão */
  rateLimitSeconds?: number;
  /** true quando o e-mail já tem conta (permite oferecer adicionar outro papel) */
  emailExists?: boolean;
  /** true quando o login falhou porque o e-mail ainda não foi confirmado */
  emailNotConfirmed?: boolean;
}

/** Converte o erro do Supabase Auth em mensagem amigável (nunca a mensagem crua do servidor). */
function toAuthResult(error: unknown, ctx: AuthErrorContext): AuthResult {
  const friendly = friendlyAuthError(error, ctx);
  return {
    ok: false,
    error: friendly.message,
    rateLimitSeconds: friendly.retryAfterSeconds,
    emailExists: friendly.kind === "email_exists" || undefined,
    emailNotConfirmed: friendly.kind === "email_not_confirmed" || undefined,
  };
}

export async function signUp(
  email: string,
  password: string,
  displayName?: string,
  options?: { userType?: "parent" | "therapist" | "clinic_coordinator" },
): Promise<AuthResult> {
  const userType = options?.userType ?? "parent";
  // Aponta para /verificar-conta para que magic links (fallback ao OTP) redirecionem corretamente
  const redirectTo =
    typeof window !== "undefined" ? `${window.location.origin}/verificar-conta` : undefined;
  const trimmedName = displayName?.trim();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: redirectTo,
      data: { ...(trimmedName ? { display_name: trimmedName } : {}), user_type: userType },
    },
  });
  if (error) {
    await logAuthEvent(null, "auth.login_failure", { stage: "signup" });
    return toAuthResult(error, "sign_up");
  }
  // Supabase retorna user com identities vazio quando o email já está cadastrado
  // (proteção contra enumeração). Detectamos aqui para dar feedback claro.
  if (data.user && data.user.identities && data.user.identities.length === 0) {
    return {
      ok: false,
      error: "Este e-mail já está cadastrado. Faça login ou recupere sua senha.",
      emailExists: true,
    };
  }
  await logAuthEvent(data.user?.id ?? null, "auth.signup_success", {});
  // Quando e-mail de confirmação está habilitado, Supabase retorna session null.
  // Nesse caso, o usuário precisa confirmar antes de ter acesso autenticado.
  return { ok: true, needsConfirmation: !data.session };
}

export async function resendVerification(email: string): Promise<AuthResult> {
  const redirectTo =
    typeof window !== "undefined" ? `${window.location.origin}/verificar-conta` : undefined;
  const { error } = await supabase.auth.resend({
    type: "signup",
    email,
    options: { emailRedirectTo: redirectTo },
  });
  if (error) return toAuthResult(error, "resend");
  return { ok: true };
}

/**
 * Confirma o cadastro com o código de 6 dígitos (OTP) enviado por e-mail.
 * Em caso de sucesso, o Supabase cria a sessão automaticamente — o usuário
 * fica autenticado e o fluxo de redirecionamento (onboarding/convite) assume.
 */
export async function verifySignupOtp(email: string, code: string): Promise<AuthResult> {
  const { data, error } = await supabase.auth.verifyOtp({
    email,
    token: code.trim(),
    type: "signup",
  });
  if (error) {
    await logAuthEvent(null, "auth.login_failure", { stage: "signup_otp" });
    return toAuthResult(error, "verify_otp");
  }
  await logAuthEvent(data.user?.id ?? null, "auth.signup_success", { method: "otp" });
  return { ok: true };
}

export async function signIn(email: string, password: string): Promise<AuthResult> {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    await logAuthEvent(null, "auth.login_failure", {});
    return toAuthResult(error, "sign_in");
  }
  await logAuthEvent(data.user?.id ?? null, "auth.login_success", {});
  // Novo session_id por login (mesmo na mesma aba após logout) + inicia o rastreamento.
  resetSessionId();
  void startSession();
  return { ok: true };
}

export async function signOut(reason: "manual" | "idle" = "manual"): Promise<void> {
  const { data } = await supabase.auth.getUser();
  await logAuthEvent(
    data.user?.id ?? null,
    reason === "idle" ? "auth.session_expired" : "auth.logout",
    {},
  );
  // Encerra a sessão ANTES do signOut (precisa do token para o ServerFn autenticado).
  await endSession(reason === "idle" ? "idle" : "logout");
  await supabase.auth.signOut();
}

export async function getSession(): Promise<Session | null> {
  const { data } = await supabase.auth.getSession();
  return data.session;
}

export function onAuthStateChange(
  callback: (session: Session | null) => void,
): { unsubscribe: () => void } {
  const { data } = supabase.auth.onAuthStateChange((_event, session) => {
    callback(session);
  });
  return { unsubscribe: () => data.subscription.unsubscribe() };
}

export async function requestPasswordReset(email: string): Promise<AuthResult> {
  const redirectTo =
    typeof window !== "undefined" ? `${window.location.origin}/redefinir-senha` : undefined;
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo });
  if (error) {
    await logAuthEvent(null, "auth.login_failure", { stage: "password_reset_request" });
    return toAuthResult(error, "password_reset");
  }
  // Intentionally generic — never confirm if email exists (prevents enumeration)
  return { ok: true };
}

export async function signInWithGoogle(opts?: {
  invite?: string;
  therapistInvite?: string;
}): Promise<void> {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const params = new URLSearchParams();
  if (opts?.invite) params.set("invite", opts.invite);
  if (opts?.therapistInvite) params.set("therapistInvite", opts.therapistInvite);
  const qs = params.toString();
  const redirectTo = `${origin}/completar-perfil${qs ? `?${qs}` : ""}`;
  await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo },
  });
}

export async function updatePassword(newPassword: string): Promise<AuthResult> {
  const { data, error } = await supabase.auth.updateUser({ password: newPassword });
  if (error) {
    return toAuthResult(error, "update_password");
  }
  await logAuthEvent(data.user?.id ?? null, "auth.password_changed", {});
  return { ok: true };
}
