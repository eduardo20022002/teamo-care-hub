import { defineConfig, loadEnv } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { nitro } from "nitro/vite";
import viteReact from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { buildCsp } from "./src/lib/security/csp";

export default defineConfig(({ mode }) => {
  // A CSP sai do vercel.json e passa a ser gerada no build a partir do
  // Supabase do ambiente (VITE_SUPABASE_URL). Produção continua igual;
  // o ambiente de testes (TEAmo - Dev) deixa de ser bloqueado. Ver doc 21.
  const env = { ...loadEnv(mode, process.cwd(), ""), ...process.env };
  const csp = buildCsp({
    VITE_SUPABASE_URL: env.VITE_SUPABASE_URL,
    CSP_EXTRA_CONNECT_SRC: env.CSP_EXTRA_CONNECT_SRC,
  });

  return {
    plugins: [
      nitro({
        preset: "vercel",
        routeRules: {
          "/**": { headers: { "Content-Security-Policy": csp } },
        },
      }),
      tanstackStart(),
      viteReact(),
      tailwindcss(),
      tsconfigPaths(),
    ],
  };
});
