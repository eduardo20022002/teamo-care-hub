// ─── ServerFns do gateway das telas da família (parte C) ─────────────────────
// Formato: src/lib/familia-clinica/contrato.ts. Regras: src/server/clinic/*.service.ts
// (parte A) + funções do S4 (aceite, finalidade, revogação). O preview do
// convite é público com rate limit por IP; o resto exige login.
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveAuditUserId } from "@/lib/audit-evidence.server";
import { verificationMethodFromClaims } from "@/lib/consent.server";
import { getClientIp, rateLimit } from "@/server/rate-limit";
import {
  acceptInviteForFamily,
  confirmSessionsForFamily,
  getInviteForFamily,
  listChildrenForInvite,
  listLinksForFamily,
  listSessionsForFamily,
  markRevokeNoticeSeenForFamily,
  notifyAbsenceForFamily,
  revokeLinkForFamily,
  undoConfirmationForFamily,
} from "@/server/clinic/familia-gateway.service";

type AuthCtx = { userId: string; claims?: { email?: unknown } };

async function emailOf(userId: string, claims?: { email?: unknown }): Promise<string | null> {
  if (typeof claims?.email === "string" && claims.email) return claims.email;
  const { data } = await supabaseAdmin.auth.admin.getUserById(userId);
  const u = data?.user;
  return u?.email && u.email_confirmed_at ? u.email : null;
}

const token = z.string().min(32).max(128);
const uuid = z.string().uuid();

export const fcGetInviteServer = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ token }).parse(d))
  .handler(async ({ data }) => {
    const request = getRequest();
    const ip = request ? getClientIp(request) : "unknown";
    if (!rateLimit(`fc-invite:${ip}`, 20, 60_000).allowed) {
      return { state: "nao_encontrado" as const, clinicName: "", clinicPhone: null, clinicEmail: null,
        invitedEmailMasked: "", expiresAt: new Date(0).toISOString(), patientPreview: null,
        viewerCanAccept: false, ownerFirstName: null, rateLimited: true };
    }
    const userId = await resolveAuditUserId(request?.headers.get("authorization") ?? null);
    const email = userId ? await emailOf(userId) : null;
    return getInviteForFamily(data.token, userId, email);
  });

export const fcListChildrenForInviteServer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ token }).parse(d))
  .handler(async ({ data, context }) => listChildrenForInvite(data.token, (context as AuthCtx).userId));

export const fcAcceptInviteServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        inviteToken: token,
        child: z.discriminatedUnion("kind", [
          z.object({ kind: z.literal("existente"), childId: uuid }),
          z.object({ kind: z.literal("criar_do_cadastro_da_clinica") }),
        ]),
        decisions: z.array(z.object({ purpose: z.enum(["vinculo_clinica", "plano_saude"]), granted: z.boolean() })).max(2),
        termKind: z.string().max(40),
        termVersion: z.string().max(40),
        guardianDeclaration: z.literal(true),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const ctx = context as AuthCtx;
    const ua = getRequest()?.headers.get("user-agent") ?? null; // sem IP (A17/S4)
    return acceptInviteForFamily(
      ctx.userId,
      await emailOf(ctx.userId, ctx.claims),
      data,
      verificationMethodFromClaims(ctx.claims as never),
      ua,
    );
  });

export const fcListLinksServer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => listLinksForFamily((context as AuthCtx).userId));

export const fcMarkRevokeNoticeSeenServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ linkId: uuid }).parse(d))
  .handler(async ({ data, context }) => {
    await markRevokeNoticeSeenForFamily((context as AuthCtx).userId, data.linkId);
    return { ok: true as const };
  });

export const fcRevokeLinkServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ linkId: uuid }).parse(d))
  .handler(async ({ data, context }) => revokeLinkForFamily((context as AuthCtx).userId, data.linkId));

export const fcListSessionsServer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ from: z.string().max(40), to: z.string().max(40) }).parse(d))
  .handler(async ({ data, context }) => listSessionsForFamily((context as AuthCtx).userId, data));

export const fcConfirmSessionsServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ sessionIds: z.array(uuid).min(1).max(20) }).parse(d))
  .handler(async ({ data, context }) => confirmSessionsForFamily((context as AuthCtx).userId, data.sessionIds));

export const fcUndoConfirmationServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ sessionId: uuid }).parse(d))
  .handler(async ({ data, context }) => undoConfirmationForFamily((context as AuthCtx).userId, data.sessionId));

export const fcNotifyAbsenceServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        sessionId: uuid,
        reason: z.enum(["crianca_doente", "imprevisto", "outro"]).nullable(),
        note: z.string().max(200).nullable(),
        acknowledgedLateNotice: z.boolean(),
      })
      .parse(d),
  )
  .handler(async ({ data, context }) => notifyAbsenceForFamily((context as AuthCtx).userId, data));
