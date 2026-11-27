#!/usr/bin/env node
/**
 * Sobe o app para os testes E2E:
 *  1. Faz SEMPRE um build novo (a menos que E2E_REUSE_BUILD=1) com um Supabase FICTÍCIO,
 *     apontando para 127.0.0.1:54321 (nada escuta lá). Assim, nenhum teste local toca no
 *     banco compartilhado com a produção.
 *  2. Serve o build com `vite preview`.
 *
 * Só usa variáveis de ambiente fictícias definidas aqui; nenhum segredo.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "../../..");
const port = String(process.env.E2E_PORT ?? 4173);
const outputDir = resolve(root, ".vercel/output");

const fakeEnv = {
  ...process.env,
  VITE_SUPABASE_URL: "http://127.0.0.1:54321",
  VITE_SUPABASE_PUBLISHABLE_KEY: "e2e-placeholder-key",
  SUPABASE_URL: "http://127.0.0.1:54321",
  SUPABASE_PUBLISHABLE_KEY: "e2e-placeholder-key",
  // Zera segredos de servidor que um .env local poderia injetar.
  SUPABASE_SERVICE_ROLE_KEY: "",
  RESEND_API_KEY: "",
  ABACATEPAY_API_KEY: "",
  SHARE_JWT_SECRET: "e2e-placeholder-secret",
  OTP_HMAC_SECRET: "e2e-placeholder-secret",
};

const npx = process.platform === "win32" ? "npx.cmd" : "npx";

// Um build antigo pode ter sido feito com o Supabase real (.env local): por segurança, sempre refaz.
if (process.env.E2E_REUSE_BUILD !== "1" || !existsSync(outputDir)) {
  console.log("[e2e] build com Supabase fictício...");
  const build = spawnSync(npx, ["vite", "build"], { cwd: root, env: fakeEnv, stdio: "inherit" });
  if (build.status !== 0) process.exit(build.status ?? 1);
} else {
  console.log("[e2e] reutilizando build existente (E2E_REUSE_BUILD=1).");
}

const preview = spawn(
  npx,
  ["vite", "preview", "--host", "127.0.0.1", "--port", port, "--strictPort"],
  {
    cwd: root,
    env: fakeEnv,
    stdio: "inherit",
  },
);
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => preview.kill(sig));
preview.on("exit", (code) => process.exit(code ?? 0));
