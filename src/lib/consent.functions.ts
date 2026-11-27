// #5 / LGPD · ServerFns de consentimento parental.
// Toda gravação acontece aqui, com service_role, via funções SQL que só o
// service_role executa (append-only no banco). O cliente só escolhe a versão
// do termo e as finalidades; usuário, data, hash do texto, base legal, IP e
// método de verificação são definidos no servidor.
import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getClientIp } from "@/server/rate-limit";
import { hashIpForEvidence } from "@/lib/audit-evidence.server";
import { CONSENT_PURPOSES } from "@/lib/consent-terms";
import { validateParentalConsent, verificationMethodFromClaims } from "@/lib/consent.server";

const purposesSchema = z.object(
  Object.fromEntries(CONSENT_PURPOSES.map((p) => [p, z.boolean().optional()])) as Record<
    (typeof CONSENT_PURPOSES)[number],
    z.ZodOptional<z.ZodBoolean>
  >,
).strict();

const consentSchema = z.object({
  termVersion: z.string().max(40),
  guardianDeclaration: z.boolean(),
  purposes: purposesSchema,
});

const createChildSchema = z.object({
  child: z.object({
    name: z.string().trim().min(1).max(80),
    birth_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    diagnoses: z.array(z.string().max(80)).max(30).default([]),
    relation: z.string().max(40).optional(),
  }),
  consent: consentSchema,
});

async function evidence(claims: Record<string, unknown> | undefined) {
  const request = getRequest();
  const ip = request ? getClientIp(request) : null;
  return {
    ip_hash: await hashIpForEvidence(ip),
    user_agent: request ? (request.headers.get("user-agent") ?? "").slice(0, 300) : null,
    verification_method: verificationMethodFromClaims(claims),
  };
}

/** Cadastra a criança e grava o consentimento do responsável na mesma transação. */
export const createChildWithConsentServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => createChildSchema.parse(d))
  .handler(async ({ data, context }) => {
    const { userId, claims } = context as any;
    const v = validateParentalConsent(data.consent, { requireStoragePurpose: true });
    if (!v.ok) throw new Error(v.error);
    const ev = await evidence(claims);
    const { data: child, error } = await (supabaseAdmin as any).rpc("create_child_with_parental_consent", {
      p_user_id: userId,
      p_name: data.child.name,
      p_birth_date: data.child.birth_date,
      p_diagnoses: data.child.diagnoses ?? [],
      p_relation: data.child.relation ?? null,
      p_term_kind: v.termKind,
      p_term_version: v.termVersion,
      p_term_sha256: v.termSha256,
      p_purposes: v.rows,
      p_guardian_declaration: true,
      p_verification_method: ev.verification_method,
      p_ip_hash: ev.ip_hash,
      p_user_agent: ev.user_agent,
      p_source: "cadastro_crianca",
    });
    if (error) {
      if (String(error.message ?? "").includes("PREMIUM_REQUIRED")) throw new Error(error.message);
      throw new Error("Não foi possível cadastrar a criança. Tente de novo.");
    }
    return child;
  });

/** Novo aceite, mudança de escolha ou revogação para uma criança já cadastrada. */
export const recordParentalConsentServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ childId: z.string().uuid(), consent: consentSchema }).parse(d))
  .handler(async ({ data, context }) => {
    const { userId, claims } = context as any;
    const v = validateParentalConsent(data.consent, { requireStoragePurpose: false });
    if (!v.ok) throw new Error(v.error);
    const ev = await evidence(claims);
    const { error } = await (supabaseAdmin as any).rpc("record_parental_consent", {
      p_user_id: userId,
      p_child_id: data.childId,
      p_term_kind: v.termKind,
      p_term_version: v.termVersion,
      p_term_sha256: v.termSha256,
      p_purposes: v.rows,
      p_guardian_declaration: true,
      p_verification_method: ev.verification_method,
      p_ip_hash: ev.ip_hash,
      p_user_agent: ev.user_agent,
      p_source: "perfil",
    });
    if (error) {
      // 42501 = criança não é do usuário; não revela se existe.
      throw new Error("Criança não encontrada.");
    }
    return { ok: true };
  });

/** Estado atual por criança e finalidade (para tela de perfil e novo aceite). */
export const getMyParentalConsentsServer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { userId } = context as any;
    const { data, error } = await (supabaseAdmin as any)
      .from("current_parental_consents")
      .select("child_id, purpose, granted, term_version, created_at")
      .eq("user_id", userId);
    if (error) throw new Error("Não foi possível carregar seus consentimentos.");
    return data ?? [];
  });
