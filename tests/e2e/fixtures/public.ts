import { test as base, expect } from "@playwright/test";

/**
 * Fixture dos testes PÚBLICOS (rodam também em produção, só navegação).
 *
 * Guarda de escrita: qualquer requisição que não seja GET/HEAD para Supabase ou para as
 * rotas de servidor do app é ABORTADA e registrada em `blockedWrites`. Mesmo um clique
 * errado num formulário não consegue criar conta, lead ou fila de espera.
 */
const WRITE_GUARD = /supabase\.co|127\.0\.0\.1:54321|localhost:54321|\/_serverFn\/|\/api\//;

type PublicFixtures = {
  blockedWrites: string[];
  pageErrors: string[];
  cspViolations: string[];
};

export const test = base.extend<PublicFixtures>({
  blockedWrites: async ({}, use) => use([]),
  pageErrors: async ({}, use) => use([]),
  cspViolations: async ({}, use) => use([]),
  page: async ({ page, blockedWrites, pageErrors, cspViolations }, use) => {
    await page.route(WRITE_GUARD, async (route) => {
      const method = route.request().method();
      if (method === "GET" || method === "HEAD" || method === "OPTIONS") return route.continue();
      blockedWrites.push(`${method} ${route.request().url()}`);
      return route.abort("blockedbyclient");
    });
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("console", (msg) => {
      if (
        msg.type() === "error" &&
        /Content Security Policy|violates the following/i.test(msg.text())
      ) {
        cspViolations.push(msg.text().slice(0, 200));
      }
    });
    await use(page);
  },
});

export { expect };

/** Rotas públicas cobertas (doc 03). `heading` = texto do título principal. */
export const PUBLIC_ROUTES = [
  { path: "/", name: "raiz", heading: /Cuidar de quem você ama/, redirectsTo: "/interesse" },
  { path: "/login", name: "login", heading: /Que bom ter você de volta/ },
  { path: "/cadastro", name: "cadastro", heading: /Crie sua conta gratuita/ },
  { path: "/recuperar-senha", name: "recuperar-senha", heading: /Recuperar senha/ },
  { path: "/redefinir-senha", name: "redefinir-senha", heading: /Redefinir senha/ },
  { path: "/interesse", name: "interesse", heading: /Cuidar de quem você ama/ },
  { path: "/privacidade", name: "privacidade", heading: /Política de Privacidade/ },
  { path: "/termos", name: "termos", heading: /Termos de Uso/ },
] as const;

/** Abre a rota e espera a hidratação do React (cliques antes disso são ignorados). */
export async function open(page: import("@playwright/test").Page, path: string) {
  const response = await page.goto(path, { waitUntil: "networkidle" });
  return response;
}
