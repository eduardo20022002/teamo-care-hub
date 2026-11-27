// S4 / A17 · ServerFns do vínculo família-clínica com consentimento.
// Toda gravação passa por funções SQL que só o service_role executa. A parte C
// da fatia 1 (telas T5, T6 e T12) chama estas funções; não grava direto.
// Auditoria em audit_logs só com IDs (nunca nome, e-mail, criança ou IP).
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { CLINIC_LINK_PURPOSES } from "@/lib/clinic-link-consent-terms";
import { verificationMethodFromClaims } from "@/lib/consent.server";
import {
  clinicLinkConsentTextSha256,
  clinicLinkErrorMessage,
  inviteTokenSha256,
  validateClinicLinkConsent,
} from "@/lib/clinic-link-consent.server";

const purposesSchema = z
  .object(
    Object.fromEntries(CLINIC_LINK_PURPOSES.map((p) => [p, z.boolean().optional()])) as Record<
      (typeof CLINIC_LINK_PURPOSES)[number],
      z.ZodOptional<z.ZodBoolean>
    >,
  )
  .strict();

const consentSchema = z.object({
  termVersion: z.string().max(40),
  guardianDeclaration: z.boolean(),
  purposes: purposesSchema,
});

function userAgent(): string | null {
  const request = getRequest();
  return request ? (request.headers.get("user-agent") ?? "").slice(0, 300) : null;
}

async function audit(userId: string, eventType: string, metadata: Record<string, string | null>) {
  await (supabaseAdmin as any).from("audit_logs").insert({ user_id: userId, event_type: eventType, metadata });
}

function fail(dbMessage: string | undefined): never {
  const e = clinicLinkErrorMessage(dbMessage);
  throw new Response(e.message, { status: e.status });
}

/** T6: aceite do convite + consentimento + escolha da criança, numa transação. */
export const acceptClinicLinkServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ token: z.string().min(20).max(200), childId: z.string().uuid(), consent: consentSchema }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { userId, claims } = context as any;
    const v = validateClinicLinkConsent(data.consent);
    if (!v.ok) throw new Response(v.error, { status: 400 });
    // E-mail vem do Auth (servidor), nunca do corpo.
    const { data: u, error: uErr } = await (supabaseAdmin as any).auth.admin.getUserById(userId);
    if (uErr || !u?.user?.email) fail(undefined);
    const { data: linkId, error } = await (supabaseAdmin as any).rpc("accept_patient_link_invite", {
      p_token_sha256: inviteTokenSha256(data.token),
      p_user_id: userId,
      p_user_email: u.user.email,
      p_child_id: data.childId,
      p_term_version: v.termVersion,
      p_term_sha256: v.termSha256,
      p_purposes: v.purposes,
      p_guardian_declaration: true,
      p_verification_method: verificationMethodFromClaims(claims),
      p_user_agent: userAgent(),
    });
    if (error) fail(error.message);
    await audit(userId, "clinic_link.accepted", {
      linkId: String(linkId),
      purposes: v.purposes.map((p) => p.purpose).join(","),
      termVersion: v.termVersion,
    });
    return { linkId: String(linkId) };
  });

/** Família muda a finalidade opcional (saldo do plano) com o vínculo ativo. */
export const updateClinicLinkConsentServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({ linkId: z.string().uuid(), termVersion: z.string().max(40), purpose: z.literal("vinculo_clinica_plano"), granted: z.boolean() })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { userId, claims } = context as any;
    const v = validateClinicLinkConsent({
      termVersion: data.termVersion,
      guardianDeclaration: true,
      purposes: { vinculo_clinica: true },
    });
    if (!v.ok) throw new Response(v.error, { status: 409 });
    const { error } = await (supabaseAdmin as any).rpc("record_clinic_link_consent", {
      p_link_id: data.linkId,
      p_user_id: userId,
      p_term_version: v.termVersion,
      p_term_sha256: clinicLinkConsentTextSha256(),
      p_purpose: data.purpose,
      p_granted: data.granted,
      p_verification_method: verificationMethodFromClaims(claims),
      p_user_agent: userAgent(),
    });
    if (error) fail(error.message);
    await audit(userId, data.granted ? "clinic_link.consent_granted" : "clinic_link.consent_revoked", {
      linkId: data.linkId,
      purposes: data.purpose,
    });
    return { ok: true };
  });

/** T12: desfazer a conexão (família que aceitou ou coordenação da clínica). */
export const revokeClinicLinkServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ linkId: z.string().uuid(), reason: z.string().trim().max(300).optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { userId } = context as any;
    const { error } = await (supabaseAdmin as any).rpc("revoke_patient_link", {
      p_link_id: data.linkId,
      p_actor_user_id: userId,
      p_reason: data.reason ?? null,
    });
    if (error) fail(error.message);
    // O motivo pode conter texto livre: não vai para a auditoria.
    await audit(userId, "clinic_link.revoked", { linkId: data.linkId });
    return { ok: true };
  });

/** "Quem acompanha": vínculos da própria conta e o estado de cada finalidade. */
export const getMyClinicLinksServer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId } = context as any;
    const { data, error } = await (supabaseAdmin as any)
      .from("current_clinic_link_consents")
      .select("patient_link_id, child_id, clinic_id, clinic_name_snapshot, purpose, granted, term_version, created_at")
      .eq("user_id", userId);
    if (error) throw new Response("Não foi possível carregar suas conexões.", { status: 500 });
    return data ?? [];
  });
