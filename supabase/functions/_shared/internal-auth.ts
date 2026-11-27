// Autenticação de chamadas internas às Edge Functions (M7: #116 #117 #94).
//
// Por que: com verify_jwt = true o gateway do Supabase só confere se o Bearer é
// um JWT assinado pelo projeto, e a chave pública (anon) embutida no frontend
// satisfaz isso. Funções que usam service_role e só devem ser chamadas pelo
// nosso backend/cron precisam conferir, dentro do handler, um segredo que o
// navegador não tem.
//
// Sem import remoto: roda em Deno (Edge Function) e em Node (vitest).

const encoder = new TextEncoder();

/**
 * Compara dois segredos em tempo constante: calcula HMAC-SHA256 dos dois com
 * uma chave aleatória por chamada e compara os digests (tamanho fixo) sem
 * retorno antecipado. Não vaza tamanho nem prefixo correto pelo tempo.
 */
export async function timingSafeEqualStr(a: string, b: string): Promise<boolean> {
  const key = await crypto.subtle.importKey(
    "raw",
    crypto.getRandomValues(new Uint8Array(32)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const [da, db] = await Promise.all([
    crypto.subtle.sign("HMAC", key, encoder.encode(a)),
    crypto.subtle.sign("HMAC", key, encoder.encode(b)),
  ]);
  const x = new Uint8Array(da);
  const y = new Uint8Array(db);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

/** Valor do Bearer do header Authorization, ou null. */
export function bearerToken(req: Request): string | null {
  const h = req.headers.get("authorization") ?? "";
  return h.toLowerCase().startsWith("bearer ") ? h.slice(7).trim() || null : null;
}

/**
 * Chamada interna = Bearer igual à service role key do projeto, ou header
 * x-internal-token igual a INTERNAL_FUNCTIONS_TOKEN (opcional, para quando o
 * backend não usar a service role key). A chave anon/publishable e JWT de
 * usuário NÃO passam.
 */
export async function isInternalCall(
  req: Request,
  secrets: { serviceRoleKey?: string | null; internalToken?: string | null },
): Promise<boolean> {
  const bearer = bearerToken(req);
  if (bearer && secrets.serviceRoleKey && (await timingSafeEqualStr(bearer, secrets.serviceRoleKey))) {
    return true;
  }
  const header = req.headers.get("x-internal-token");
  if (header && secrets.internalToken && (await timingSafeEqualStr(header, secrets.internalToken))) {
    return true;
  }
  return false;
}

export function unauthorized(): Response {
  return new Response(JSON.stringify({ ok: false, error: "Unauthorized" }), {
    status: 401,
    headers: { "Content-Type": "application/json" },
  });
}
