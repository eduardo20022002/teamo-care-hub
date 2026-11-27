// Trilha de auditoria e evidências confiáveis (M7: #74 #104). Server-only.
//
// Regra: dado que vai servir de evidência (quem fez, de onde) é derivado no
// servidor a partir da requisição, nunca aceito do corpo enviado pelo cliente.
import { createClient } from "@supabase/supabase-js";

/** Verifica um access token do Supabase e devolve o sub (user id), ou null. */
export async function verifySupabaseAccessToken(token: string): Promise<string | null> {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) return null;
  const client = createClient(url, key, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.getClaims(token);
  if (error || !data?.claims?.sub) return null;
  return data.claims.sub as string;
}

/**
 * #74: o user_id do evento de auditoria vem do token verificado da própria
 * requisição. Sem token válido, o evento é gravado sem usuário (nunca com um
 * userId informado pelo cliente).
 */
export async function resolveAuditUserId(
  authorization: string | null,
  verify: (token: string) => Promise<string | null> = verifySupabaseAccessToken,
): Promise<string | null> {
  if (!authorization?.startsWith("Bearer ")) return null;
  const token = authorization.slice(7).trim();
  if (!token) return null;
  try {
    return await verify(token);
  } catch {
    return null;
  }
}

/**
 * #104: hash do IP real da requisição para evidência de confirmação.
 * Com IP_HASH_PEPPER definido usa HMAC-SHA256 (não reversível por força bruta do
 * espaço IPv4); sem ele mantém o SHA-256 truncado usado hoje.
 */
export async function hashIpForEvidence(
  ip: string | null | undefined,
  pepper: string | undefined = process.env.IP_HASH_PEPPER,
): Promise<string | null> {
  if (!ip || ip === "unknown") return null;
  const enc = new TextEncoder();
  let digest: ArrayBuffer;
  if (pepper) {
    const key = await crypto.subtle.importKey("raw", enc.encode(pepper), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    digest = await crypto.subtle.sign("HMAC", key, enc.encode(ip));
  } else {
    digest = await crypto.subtle.digest("SHA-256", enc.encode(ip));
  }
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 16);
}
