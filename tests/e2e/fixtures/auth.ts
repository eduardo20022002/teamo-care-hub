import { test as base, expect } from "@playwright/test";
import { authenticatedSkipReason, E2E } from "../support/env";
import { LoginPage } from "../support/pages/auth";

/**
 * Fixture dos testes LOGADOS.
 *
 * - `gate` (automática): pula o teste, com o motivo, se faltar E2E_EMAIL/E2E_PASSWORD,
 *   E2E_ALLOW_WRITE=true ou E2E_BASE_URL, ou se o host usar o Supabase de produção.
 * - `app`: página já autenticada pela interface de login.
 */
export const test = base.extend<{ gate: void; app: import("@playwright/test").Page }>({
  gate: [
    async ({}, use, testInfo) => {
      const reason = authenticatedSkipReason();
      testInfo.skip(reason !== null, reason ?? "");
      await use();
    },
    { auto: true },
  ],
  app: async ({ page, gate: _gate }, use) => {
    await new LoginPage(page).login(E2E.email, E2E.password);
    await use(page);
  },
});

export { expect };
