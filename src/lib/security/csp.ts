// Content-Security-Policy montada a partir das variáveis de ambiente do build.
//
// Antes a CSP ficava fixa no vercel.json com o host do Supabase de produção,
// e um build apontado para outro projeto (ex.: o "TEAmo - Dev") era bloqueado
// pelo navegador. Agora o host vem de VITE_SUPABASE_URL (o mesmo que o app usa)
// e, opcionalmente, de CSP_EXTRA_CONNECT_SRC (lista separada por espaço).
// Sem variável, cai no host de produção: comportamento igual ao anterior.
//
// Módulo puro (sem imports) para rodar no vite.config.ts e nos testes.

export const PRODUCTION_SUPABASE_URL = "https://oguqnqdqqqzvfrdztykz.supabase.co";
const R2_PUBLIC = "https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev";

export interface CspEnv {
  VITE_SUPABASE_URL?: string;
  CSP_EXTRA_CONNECT_SRC?: string;
}

/** Origem https://<host> validada; lança erro se a URL não for https. */
export function supabaseOrigin(raw: string | undefined): string {
  const value = (raw ?? "").trim() || PRODUCTION_SUPABASE_URL;
  const url = new URL(value);
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !local) {
    throw new Error(`VITE_SUPABASE_URL precisa ser https (recebido: ${url.protocol})`);
  }
  return url.origin;
}

export function buildCsp(env: CspEnv = {}): string {
  const origin = supabaseOrigin(env.VITE_SUPABASE_URL);
  const ws = origin.replace(/^http/, "ws");
  const extra = (env.CSP_EXTRA_CONNECT_SRC ?? "")
    .split(/\s+/)
    .filter((s) => /^(https|wss):\/\/[a-z0-9.-]+(:\d+)?$/i.test(s));
  const connect = Array.from(new Set(["'self'", origin, ws, ...extra]));
  return [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    `img-src 'self' data: blob: ${R2_PUBLIC} ${origin}`,
    `connect-src ${connect.join(" ")}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
}
