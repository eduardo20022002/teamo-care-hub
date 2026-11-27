import { defineConfig, devices } from "@playwright/test";

/**
 * Suíte E2E do TEAmo (Playwright + axe-core).
 *
 * - Sem E2E_BASE_URL: sobe um build local (vite preview em 127.0.0.1:4173) com Supabase
 *   FICTÍCIO (nenhuma chamada chega ao banco de produção). Ver tests/e2e/support/serve.mjs.
 * - Com E2E_BASE_URL: testa a URL indicada, sem subir servidor.
 *
 * Detalhes e variáveis: tests/e2e/README.md
 */
const externalBaseURL = process.env.E2E_BASE_URL?.replace(/\/$/, "");
const LOCAL_PORT = Number(process.env.E2E_PORT ?? 4173);
const baseURL = externalBaseURL ?? `http://127.0.0.1:${LOCAL_PORT}`;

// Staging protegido pela Vercel: com o segredo de automação, os testes passam
// pela proteção (o segredo vem do ambiente, nunca do repositório).
const bypass = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;
const common = {
  locale: "pt-BR",
  timezoneId: "America/Sao_Paulo",
  colorScheme: "light" as const,
  ...(bypass
    ? { extraHTTPHeaders: { "x-vercel-protection-bypass": bypass, "x-vercel-set-bypass-cookie": "true" } }
    : {}),
};

export default defineConfig({
  testDir: "./tests/e2e",
  outputDir: "./test-results",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  timeout: 45_000,
  expect: { timeout: 8_000 },
  reporter: [
    ["list"],
    ["html", { outputFolder: "playwright-report", open: "never" }],
    ...(process.env.CI ? ([["github"]] as const) : []),
  ],
  use: {
    baseURL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
    ...common,
  },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], ...common, viewport: { width: 1366, height: 768 } },
    },
    {
      name: "mobile",
      use: {
        ...devices["Desktop Chrome"],
        ...common,
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 3,
      },
    },
  ],
  webServer: externalBaseURL
    ? undefined
    : {
        command: "node tests/e2e/support/serve.mjs",
        url: `${baseURL}/login`,
        reuseExistingServer: !process.env.CI,
        timeout: 240_000,
        stdout: "ignore",
        stderr: "pipe",
      },
});
