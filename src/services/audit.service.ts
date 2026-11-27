import { supabase } from "@/integrations/supabase/client";
import type { AuthEventType } from "@/types/database";
import { logAuthEventServer } from "@/lib/audit.functions";
import { authHeaders } from "@/lib/auth-headers";

/**
 * Registra evento de autenticação.
 *
 * Eventos de sucesso passam pela server function (autoridade única).
 * Eventos de falha de login (usuário ainda não autenticado) usam o cliente
 * com RLS restrita: somente `auth.login_failure` com user_id = null é aceito.
 *
 * Falhas de log não bloqueiam o fluxo do usuário.
 */
export async function logAuthEvent(
  userId: string | null,
  eventType: AuthEventType,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  try {
    if (eventType === "auth.login_failure") {
      // Usuário não autenticado — único caminho aceito pela RLS de anon.
      // Nunca armazenar PHI (email, phone, cpf) em audit_logs.
      const PHI_KEYS = new Set(["password", "email", "phone", "cpf", "secret", "token", "otp"]);
      const safeMetadata = Object.fromEntries(
        Object.entries(metadata).filter(([k]) => !PHI_KEYS.has(k.toLowerCase())),
      );
      await supabase.from("audit_logs").insert({
        user_id: null,
        event_type: eventType,
        metadata: safeMetadata as never,
      });
      return;
    }
    // Demais eventos exigem servidor (RLS bloqueia insert autenticado).
    // O servidor identifica o usuário pelo token da sessão (#74); userId é ignorado lá.
    await logAuthEventServer({ data: { userId, eventType, metadata }, headers: await authHeaders() });
  } catch {
    // intencionalmente silencioso — auditoria não deve quebrar a UX
  }
}
