import { describe, expect, it } from "vitest";
import { buildCsp, PRODUCTION_SUPABASE_URL } from "./csp";

const PREVIOUS_VERCEL_JSON_CSP =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob: https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev https://oguqnqdqqqzvfrdztykz.supabase.co; connect-src 'self' https://oguqnqdqqqzvfrdztykz.supabase.co wss://oguqnqdqqqzvfrdztykz.supabase.co; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";

describe("buildCsp", () => {
  it("sem variável é idêntica à CSP que estava no vercel.json", () => {
    expect(buildCsp({})).toBe(PREVIOUS_VERCEL_JSON_CSP);
    expect(buildCsp({ VITE_SUPABASE_URL: PRODUCTION_SUPABASE_URL })).toBe(PREVIOUS_VERCEL_JSON_CSP);
  });

  it("usa o host do Supabase do ambiente (ex.: TEAmo - Dev) e não o de produção", () => {
    const csp = buildCsp({ VITE_SUPABASE_URL: "https://abcdefghijklmnopqrst.supabase.co/" });
    expect(csp).toContain(
      "connect-src 'self' https://abcdefghijklmnopqrst.supabase.co wss://abcdefghijklmnopqrst.supabase.co",
    );
    expect(csp).toContain(
      "img-src 'self' data: blob: https://pub-bb2e103a32db4e198524a2e9ed8f35b4.r2.dev https://abcdefghijklmnopqrst.supabase.co",
    );
    expect(csp).not.toContain("oguqnqdqqqzvfrdztykz");
  });

  it("aceita extras válidos e ignora valores que injetariam diretivas", () => {
    const csp = buildCsp({
      CSP_EXTRA_CONNECT_SRC: "https://ok.example.com x; script-src * wss://ws.example.com",
    });
    expect(csp).toContain("https://ok.example.com");
    expect(csp).toContain("wss://ws.example.com");
    expect(csp).not.toContain("script-src *");
  });

  it("recusa Supabase sem https fora de localhost", () => {
    expect(() => buildCsp({ VITE_SUPABASE_URL: "http://exemplo.supabase.co" })).toThrow();
    expect(buildCsp({ VITE_SUPABASE_URL: "http://127.0.0.1:54321" })).toContain(
      "ws://127.0.0.1:54321",
    );
  });
});
