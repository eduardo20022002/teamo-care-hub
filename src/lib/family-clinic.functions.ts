// ─── ServerFns da família: conexão com a clínica e agenda (fatia 1 · A) ──────
// Contrato: src/types/fatia1.ts (FATIA1_SERVER_FNS). Regras de negócio em
// src/server/clinic/links.service.ts e family.service.ts.
// getLinkInvitePreviewServer é público (sem login obrigatório) com rate limit
// por IP; as demais exigem requireSupabaseAuth.
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { resolveAuditUserId } from "@/lib/audit-evidence.server";
import { verificationMethodFromClaims } from "@/lib/consent.server";
import { getClientIp, rateLimit } from "@/server/rate-limit";
import { fail } from "@/server/clinic/access.server";
import {
  acceptLinkInvite,
  ackRevokedNotice,
  getFamilyLinkInvite,
  getLinkInvitePreview,
  listFamilyClinicLinks,
  revokeLinkByFamily,
} from "@/server/clinic/links.service";
import { confirmFamilySessions, listFamilyClinicSessions } from "@/server/clinic/family.service";
import {
  acceptLinkInviteInput,
  familyConfirmInput,
  familySessionsInput,
  revokeLinkByFamilyInput,
  type FamilyInviteView,
  type LinkInvitePreview,
  type Result,
} from "@/types/fatia1";

type AuthCtx = { userId: string; claims?: Record<string, unknown> & { email?: unknown } };

/** E-mail confirmado da conta, lido no Auth (S5: o claim do JWT não prova confirmação). */
async function verifiedEmail(ctx: AuthCtx): Promise<string | null> {
  const { data } = await supabaseAdmin.auth.admin.getUserById(ctx.userId);
  const u = data?.user;
  return u?.email && u.email_confirmed_at ? u.email : null;
}

// ─── Convite (público com rate limit) ────────────────────────────────────────
export const getLinkInvitePreviewServer = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ token: z.string().min(32).max(128) }).parse(d))
  .handler(async ({ data }): Promise<Result<LinkInvitePreview>> => {
    const request = getRequest();
    const ip = request ? getClientIp(request) : "unknown";
    const rl = rateLimit(`link-invite-preview:${ip}`, 10, 60_000);
    if (!rl.allowed)
      return fail("sem_acesso", "Muitas tentativas. Espere um minuto e tente de novo.");
    // Login é opcional aqui: com token válido, lista as crianças da conta.
    const userId = await resolveAuditUserId(request?.headers.get("authorization") ?? null);
    return getLinkInvitePreview(data.token, userId);
  });

/** C2: visão do convite para a T6 (estado + dados mínimos). Público com rate limit. */
export const getFamilyLinkInviteServer = createServerFn({ method: "GET" })
  .inputValidator((d) => z.object({ token: z.string().min(1).max(200) }).parse(d))
  .handler(async ({ data }): Promise<Result<FamilyInviteView>> => {
    const request = getRequest();
    const ip = request ? getClientIp(request) : "unknown";
    const rl = rateLimit(`family-invite-view:${ip}`, 20, 60_000);
    if (!rl.allowed)
      return fail("muitas_tentativas", "Muitas tentativas. Espere um minuto e tente de novo.");
    const userId = await resolveAuditUserId(request?.headers.get("authorization") ?? null);
    return getFamilyLinkInvite(data.token, userId, (id) => verifiedEmail({ userId: id }));
  });

export const acceptLinkInviteServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => acceptLinkInviteInput.parse(d))
  .handler(async ({ data, context }) => {
    const ctx = context as AuthCtx;
    const request = getRequest();
    // S5 / A17: nada de IP (nem hash) no registro de consentimento.
    const userAgent = request?.headers.get("user-agent") ?? null;
    return acceptLinkInvite(
      ctx.userId,
      await verifiedEmail(ctx),
      data,
      verificationMethodFromClaims(ctx.claims),
      userAgent,
    );
  });

// ─── Vínculos ────────────────────────────────────────────────────────────────
export const listFamilyClinicLinksServer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => listFamilyClinicLinks((context as AuthCtx).userId));

export const revokeLinkByFamilyServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => revokeLinkByFamilyInput.parse(d))
  .handler(async ({ data, context }) => revokeLinkByFamily((context as AuthCtx).userId, data));

export const ackRevokedNoticeServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ linkId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => ackRevokedNotice((context as AuthCtx).userId, data.linkId));

// ─── Agenda da família ───────────────────────────────────────────────────────
export const listFamilyClinicSessionsServer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => familySessionsInput.parse(d))
  .handler(async ({ data, context }) =>
    listFamilyClinicSessions((context as AuthCtx).userId, data),
  );

export const confirmFamilySessionsServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => familyConfirmInput.parse(d))
  .handler(async ({ data, context }) => confirmFamilySessions((context as AuthCtx).userId, data));
