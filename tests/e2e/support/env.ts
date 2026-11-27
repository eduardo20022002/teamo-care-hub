/**
 * Leitura central das variáveis de ambiente da suíte E2E.
 * Nenhum valor secreto vive no repositório: tudo vem do ambiente (ou dos Secrets do GitHub).
 */

export const E2E = {
  /** URL externa. Vazio = build local com Supabase fictício. */
  baseURL: process.env.E2E_BASE_URL?.replace(/\/$/, "") ?? "",
  email: process.env.E2E_EMAIL ?? "",
  password: process.env.E2E_PASSWORD ?? "",
  allowWrite: process.env.E2E_ALLOW_WRITE === "true",
  /** Opcional: conta com e-mail NÃO confirmado, para o teste do problema 1. */
  unconfirmedEmail: process.env.E2E_UNCONFIRMED_EMAIL ?? "",
  unconfirmedPassword: process.env.E2E_UNCONFIRMED_PASSWORD ?? "",
  /** Opcional: conta premium (compartilhamento externo exige plano premium). */
  premium: process.env.E2E_ACCOUNT_IS_PREMIUM === "true",
};

/**
 * Hosts que usam o Supabase de produção (projeto compartilhado).
 * Testes logados NUNCA rodam contra eles, mesmo com as variáveis preenchidas.
 * Para bloquear hosts extras: E2E_EXTRA_BLOCKED_HOSTS="a.com,b.com".
 */
const BLOCKED_HOSTS = [
  "teamotech.online",
  "www.teamotech.online",
  "teamo-care-hub-dev.vercel.app",
  ...(process.env.E2E_EXTRA_BLOCKED_HOSTS?.split(",")
    .map((h) => h.trim())
    .filter(Boolean) ?? []),
];

/** Retorna o motivo do skip dos testes logados, ou null se podem rodar. */
export function authenticatedSkipReason(): string | null {
  if (!E2E.email || !E2E.password) {
    return "Testes logados desligados: defina E2E_EMAIL e E2E_PASSWORD (conta fictícia QA).";
  }
  if (!E2E.allowWrite) {
    return "Testes logados desligados: defina E2E_ALLOW_WRITE=true (eles criam dados fictícios 'QA').";
  }
  if (!E2E.baseURL) {
    return "Testes logados desligados: defina E2E_BASE_URL apontando para um ambiente com Supabase de TESTES (o build local usa Supabase fictício).";
  }
  const host = new URL(E2E.baseURL).hostname;
  if (BLOCKED_HOSTS.includes(host)) {
    return `Testes logados bloqueados em ${host}: esse host usa o Supabase de produção. Use um ambiente com Supabase próprio.`;
  }
  return null;
}

/** Texto único e rastreável para dados criados pela suíte. Sempre começa com "QA". */
export function qa(label: string): string {
  return `QA ${label} ${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}`;
}
