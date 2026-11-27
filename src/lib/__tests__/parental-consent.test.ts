// #5 / LGPD art. 8 §2, 11 I, 14 §1 · consentimento parental gravado no servidor.
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { validateParentalConsent, parentalConsentTextSha256, verificationMethodFromClaims } from "@/lib/consent.server";
import { PARENTAL_CONSENT_VERSION, CONSENT_PURPOSES } from "@/lib/consent-terms";

const root = resolve(__dirname, "../../..");
const read = (p: string) => readFileSync(resolve(root, p), "utf8");
const ok = { termVersion: PARENTAL_CONSENT_VERSION, guardianDeclaration: true, purposes: { dados_saude_crianca: true } };

describe("validateParentalConsent", () => {
  it("aceita o termo vigente com declaração e finalidade obrigatória; servidor define base legal e hash", () => {
    const v = validateParentalConsent({ ...ok, purposes: { dados_saude_crianca: true, comunicacoes: false } }, { requireStoragePurpose: true });
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.rows).toEqual([
      { purpose: "dados_saude_crianca", granted: true, legal_basis: "lgpd_art11_I_art14_par1" },
      { purpose: "comunicacoes", granted: false, legal_basis: "lgpd_art7_I" },
    ]);
    expect(v.termSha256).toMatch(/^[0-9a-f]{64}$/);
  });
  it("recusa versão de termo diferente da vigente", () => {
    expect(validateParentalConsent({ ...ok, termVersion: "2020-01-01.v0" }, { requireStoragePurpose: true }).ok).toBe(false);
  });
  it("recusa sem a declaração de responsável legal", () => {
    expect(validateParentalConsent({ ...ok, guardianDeclaration: false }, { requireStoragePurpose: true }).ok).toBe(false);
  });
  it("no cadastro exige a finalidade de guarda; no perfil permite revogar", () => {
    const rev = { ...ok, purposes: { dados_saude_crianca: false } };
    expect(validateParentalConsent(rev, { requireStoragePurpose: true }).ok).toBe(false);
    expect(validateParentalConsent(rev, { requireStoragePurpose: false }).ok).toBe(true);
  });
  it("recusa finalidade desconhecida e escolha vazia", () => {
    expect(validateParentalConsent({ ...ok, purposes: { marketing_terceiros: true } as any }, { requireStoragePurpose: false }).ok).toBe(false);
    expect(validateParentalConsent({ ...ok, purposes: {} }, { requireStoragePurpose: false }).ok).toBe(false);
  });
  it("ignora campos forjados pelo cliente (data, hash, base legal, usuário)", () => {
    const v = validateParentalConsent({ ...ok, createdAt: "2001-01-01", termSha256: "f".repeat(64), userId: "x", legal_basis: "x" } as any, { requireStoragePurpose: true });
    expect(v.ok && v.termSha256).toBe(parentalConsentTextSha256());
    expect(JSON.stringify(v)).not.toContain("2001-01-01");
  });
});

describe("termo publicado x banco", () => {
  it("o hash do texto do código é o mesmo semeado na migração (mudar o texto exige nova versão)", () => {
    const sql = read("supabase/migrations/20261127020000_parental_consent_records.sql");
    expect(sql).toContain(`'${PARENTAL_CONSENT_VERSION}', '${parentalConsentTextSha256()}'`);
  });
  it("as finalidades do código são as do CHECK do banco", () => {
    const sql = read("supabase/migrations/20261127020000_parental_consent_records.sql");
    for (const p of CONSENT_PURPOSES) expect(sql).toContain(`'${p}'`);
  });
});

describe("ligação no app", () => {
  it("cadastro de criança passa pela ServerFn com consentimento, não pelo insert direto", () => {
    const svc = read("src/services/children.service.ts");
    expect(svc).toContain("createChildWithConsentServer(");
    expect(svc).not.toMatch(/from\("children"\)\s*\.insert/);
  });
  it("ServerFns exigem sessão e gravam pelo servidor", () => {
    const fn = read("src/lib/consent.functions.ts");
    expect(fn.match(/requireSupabaseAuth/g)?.length).toBeGreaterThanOrEqual(4);
    expect(fn).toContain('rpc("create_child_with_parental_consent"');
    expect(fn).toContain('rpc("record_parental_consent"');
    expect(fn).toContain("p_user_id: userId");
  });
  it("o formulário mostra a etapa de consentimento sem opção pré-marcada", () => {
    expect(read("src/components/children/ChildFormSheet.tsx")).toContain("<ParentalConsentStep");
    expect(read("src/components/children/ParentalConsentStep.tsx")).toMatch(/dados_saude_crianca: false,[\s\S]*comunicacoes: false/);
  });
});

describe("verificationMethodFromClaims", () => {
  it("registra método e nível de autenticação, sem dado pessoal", () => {
    expect(verificationMethodFromClaims({ aal: "aal2", amr: [{ method: "password" }, { method: "totp" }], email: "x@y" })).toBe(
      "email_confirmado_sessao:aal2:password+totp",
    );
    expect(verificationMethodFromClaims(undefined)).toBeNull();
  });
});
