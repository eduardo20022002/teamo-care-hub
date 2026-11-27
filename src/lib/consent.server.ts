// #5 / LGPD art. 8 §2, 11 I, 14 §1 e §5 · consentimento parental gravado no servidor.
// Regras puras (testáveis sem banco). As ServerFns ficam em consent.functions.ts.
import { createHash } from "node:crypto";
import {
  CONSENT_PURPOSES,
  PARENTAL_CONSENT_FULL_TEXT,
  PARENTAL_CONSENT_KIND,
  PARENTAL_CONSENT_VERSION,
  PURPOSE_LEGAL_BASIS,
  REQUIRED_PURPOSE,
  type ConsentPurpose,
} from "@/lib/consent-terms";

export function parentalConsentTextSha256(text: string = PARENTAL_CONSENT_FULL_TEXT): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export interface ParentalConsentInput {
  termVersion: string;
  guardianDeclaration: boolean;
  purposes: Partial<Record<ConsentPurpose, boolean>>;
}

export interface ConsentRow {
  purpose: ConsentPurpose;
  granted: boolean;
  legal_basis: string;
}

export type ConsentValidation =
  | { ok: true; rows: ConsentRow[]; termKind: string; termVersion: string; termSha256: string }
  | { ok: false; error: string };

/**
 * Valida o que veio do cliente. Nunca confia em data, hash, base legal ou
 * identidade vindas do corpo: só a versão escolhida e as escolhas por finalidade.
 * `requireStoragePurpose`: no cadastro da criança a finalidade (a) é obrigatória.
 */
export function validateParentalConsent(
  input: ParentalConsentInput,
  opts: { requireStoragePurpose: boolean },
): ConsentValidation {
  if (input.termVersion !== PARENTAL_CONSENT_VERSION) {
    return { ok: false, error: "A versão do termo mudou. Recarregue a página e leia o termo atualizado." };
  }
  if (input.guardianDeclaration !== true) {
    return { ok: false, error: "Confirme que você é mãe, pai ou responsável legal pela criança." };
  }
  const rows: ConsentRow[] = [];
  for (const purpose of CONSENT_PURPOSES) {
    const v = input.purposes?.[purpose];
    if (v === undefined) continue;
    if (typeof v !== "boolean") return { ok: false, error: "Escolha inválida." };
    rows.push({ purpose, granted: v, legal_basis: PURPOSE_LEGAL_BASIS[purpose] });
  }
  for (const k of Object.keys(input.purposes ?? {})) {
    if (!(CONSENT_PURPOSES as readonly string[]).includes(k)) return { ok: false, error: "Finalidade desconhecida." };
  }
  if (opts.requireStoragePurpose && !rows.some((r) => r.purpose === REQUIRED_PURPOSE && r.granted)) {
    return {
      ok: false,
      error: "Para guardar os dados da criança no TEAmo é preciso autorizar a finalidade de guarda e organização.",
    };
  }
  if (rows.length === 0) return { ok: false, error: "Nenhuma escolha informada." };
  return {
    ok: true,
    rows,
    termKind: PARENTAL_CONSENT_KIND,
    termVersion: PARENTAL_CONSENT_VERSION,
    termSha256: parentalConsentTextSha256(),
  };
}

/** Método de verificação do responsável (art. 14 §5): hoje, e-mail confirmado. */
export function verificationMethodFromClaims(claims: Record<string, unknown> | undefined): string | null {
  if (!claims) return null;
  // Supabase: email_confirmed_at não vem no JWT; o access token só é emitido
  // após confirmação quando "Confirm email" está ligado. Registramos o método
  // e o AAL (mfa) para a trilha.
  const aal = typeof claims.aal === "string" ? claims.aal : "aal1";
  const amr = Array.isArray(claims.amr)
    ? (claims.amr as Array<{ method?: string }>).map((m) => m?.method).filter(Boolean).join("+")
    : "";
  return `email_confirmado_sessao:${aal}${amr ? ":" + amr : ""}`.slice(0, 80);
}
