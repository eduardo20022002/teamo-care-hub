import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { logger } from "@/lib/logger";
import type { Json } from "@/integrations/supabase/types";
import { rateLimit, getClientIp } from "@/server/rate-limit";
import { resolveAuditUserId } from "@/lib/audit-evidence.server";

const ALLOWED_EVENTS = [
  "auth.signup_success",
  "auth.login_success",
  "auth.logout",
  "auth.session_expired",
  "auth.password_changed",
] as const;

const logAuthEventSchema = z.object({
  // Mantido por compatibilidade com o cliente, mas IGNORADO (#74): o usuário do
  // evento vem do token verificado da requisição.
  userId: z.string().uuid().nullable().optional(),
  eventType: z.enum(ALLOWED_EVENTS),
  // Free-form metadata is bounded and stripped of obviously sensitive keys.
  metadata: z.record(z.string(), z.unknown()).optional().default({}),
});

function sanitizeMetadata(meta: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta)) {
    const lower = k.toLowerCase();
    if (
      lower === "password" ||
      lower === "secret" ||
      lower === "token" ||
      lower === "otp" ||
      lower === "email" ||   // PHI — use userId instead
      lower === "phone" ||   // PHI
      lower === "cpf"        // PHI
    ) continue;
    out[k] = v;
  }
  return out;
}

/**
 * Server-only audit log insert. RLS nega INSERT autenticado em audit_logs, mas
 * esta ServerFn é pública: por isso (#74) ela tem rate limit por IP e grava como
 * user_id apenas o usuário do token verificado da própria requisição.
 */
export const logAuthEventServer = createServerFn({ method: "POST" })
  .inputValidator((data) => logAuthEventSchema.parse(data))
  .handler(async ({ data }) => {
    const request = getRequest();
    const ip = request ? getClientIp(request) : "unknown";
    if (!rateLimit(`audit:${ip}`, 20, 60_000).allowed) {
      return { ok: false as const, error: "rate_limited" };
    }
    const userId = await resolveAuditUserId(request?.headers.get("authorization") ?? null);

    const metadata = sanitizeMetadata(data.metadata);
    if (Object.keys(metadata).length > 32) {
      // Cap metadata size — no large payloads in audit storage.
      return { ok: false as const, error: "metadata_too_large" };
    }
    const { error } = await supabaseAdmin.from("audit_logs").insert({
      user_id: userId,
      event_type: data.eventType,
      metadata: metadata as Json,
    });
    if (error) {
      logger.error("audit.log_insert_failed", {
        eventType: data.eventType,
        failureCode: "insert_failed",
      });
      return { ok: false as const, error: "insert_failed" };
    }
    return { ok: true as const };
  });
