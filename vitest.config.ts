import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// Testes unitários de segurança (M7): isolamento de tenant nas ServerFns,
// autenticação das Edge Functions e trilha de auditoria. Rodar: `npm test`.
// Testes de RLS (pgTAP) ficam em supabase/tests e rodam com `npm run test:rls`.
export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "supabase/functions/**/*.test.ts"],
  },
});
