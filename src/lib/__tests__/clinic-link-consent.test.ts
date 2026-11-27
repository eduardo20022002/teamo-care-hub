// S4 / A17 · consentimento do vínculo família-clínica (sem IP, prova guardada).
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  clinicLinkConsentTextSha256,
  clinicLinkErrorMessage,
  inviteTokenSha256,
  validateClinicLinkConsent,
} from "@/lib/clinic-link-consent.server";
import { CLINIC_LINK_CONSENT_VERSION, CLINIC_LINK_CONSENT_FULL_TEXT } from "@/lib/clinic-link-consent-terms";

const root = resolve(__dirname, "../../..");
const read = (p: string) => readFileSync(resolve(root, p), "utf8");
const MIGRATION = "supabase/migrations/20261127110000_s4_clinic_link_consent.sql";
const ok = { termVersion: CLINIC_LINK_CONSENT_VERSION, guardianDeclaration: true, purposes: { vinculo_clinica: true } };

describe("validateClinicLinkConsent", () => {
  it("aceita só a caixa obrigatória e não envia a opcional desmarcada (UX52-T6-01)", () => {
    const v = validateClinicLinkConsent({ ...ok, purposes: { vinculo_clinica: true, vinculo_clinica_plano: false } });
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    expect(v.purposes).toEqual([{ purpose: "vinculo_clinica", granted: true }]);
    expect(v.termSha256).toBe(clinicLinkConsentTextSha256());
  });
  it("recusa sem a caixa 1, sem declaração, versão velha ou finalidade desconhecida", () => {
    expect(validateClinicLinkConsent({ ...ok, purposes: { vinculo_clinica_plano: true } }).ok).toBe(false);
    expect(validateClinicLinkConsent({ ...ok, guardianDeclaration: false }).ok).toBe(false);
    expect(validateClinicLinkConsent({ ...ok, termVersion: "2020-01-01.v0" }).ok).toBe(false);
    expect(validateClinicLinkConsent({ ...ok, purposes: { vinculo_clinica: true, marketing: true } as any }).ok).toBe(false);
  });
  it("hash do termo no código bate com o publicado na migração", () => {
    expect(read(MIGRATION)).toContain(`'vinculo_clinica', '${CLINIC_LINK_CONSENT_VERSION}', '${clinicLinkConsentTextSha256()}'`);
  });
  it("termo identifica o controlador, a revogação e a guarda da prova sem IP", () => {
    expect(CLINIC_LINK_CONSENT_FULL_TEXT).toContain("Eduardo Meirelles Terra");
    expect(CLINIC_LINK_CONSENT_FULL_TEXT).toContain("Não guardamos o seu endereço IP");
    expect(CLINIC_LINK_CONSENT_FULL_TEXT).toContain("5 anos");
    expect(CLINIC_LINK_CONSENT_FULL_TEXT).not.toMatch(/UFPE|TCC/);
  });
});

describe("token e mensagens", () => {
  it("token do convite vira SHA-256", () => {
    expect(inviteTokenSha256("abc")).toMatch(/^[0-9a-f]{64}$/);
  });
  it("erro do banco vira mensagem sem detalhe interno", () => {
    expect(clinicLinkErrorMessage("LINK_INVITE_OTHER_EMAIL").status).toBe(403);
    expect(clinicLinkErrorMessage("LINK_INVITE_INVALID").status).toBe(410);
    expect(clinicLinkErrorMessage('relation "x" does not exist').message).not.toContain("relation");
  });
});

describe("ligação no servidor (sem IP, sem dado pessoal na auditoria)", () => {
  const fns = read("src/lib/clinic-link-consent.functions.ts");
  const parental = read("src/lib/consent.functions.ts");
  it("nenhuma ServerFn de consentimento lê ou grava IP", () => {
    for (const src of [fns, parental]) {
      expect(src).not.toMatch(/getClientIp|hashIpForEvidence|ip_hash/);
    }
  });
  it("e-mail do aceite vem do Auth, não do corpo", () => {
    expect(fns).toContain("auth.admin.getUserById(userId)");
    expect(fns).not.toMatch(/data\.email/);
  });
  it("auditoria só leva IDs (sem motivo em texto livre, nome ou e-mail)", () => {
    const audits = fns.match(/await audit\(userId,[\s\S]*?\}\);/g) ?? [];
    expect(audits.length).toBe(3);
    for (const a of audits) expect(a).not.toMatch(/reason|email|name|childId/);
  });
  it("migração tira a cascata e guarda a prova por 5 anos", () => {
    const sql = read(MIGRATION);
    expect(sql).toContain("DROP CONSTRAINT IF EXISTS consent_records_user_id_fkey");
    expect(sql).toContain("DROP COLUMN IF EXISTS ip_hash");
    expect(sql).toContain("interval '5 years'");
  });
});
