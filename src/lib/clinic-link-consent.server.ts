// S4 / A17 · consentimento do vínculo família-clínica. Regras puras (testáveis
// sem banco). As ServerFns ficam em clinic-link-consent.functions.ts.
import { createHash } from "node:crypto";
import {
  CLINIC_LINK_CONSENT_FULL_TEXT,
  CLINIC_LINK_CONSENT_VERSION,
  CLINIC_LINK_PURPOSES,
  CLINIC_LINK_REQUIRED_PURPOSE,
  type ClinicLinkPurpose,
} from "@/lib/clinic-link-consent-terms";

export function clinicLinkConsentTextSha256(text: string = CLINIC_LINK_CONSENT_FULL_TEXT): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** O token do convite nunca é guardado em claro: o banco guarda só o SHA-256. */
export function inviteTokenSha256(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export interface ClinicLinkConsentInput {
  termVersion: string;
  guardianDeclaration: boolean;
  purposes: Partial<Record<ClinicLinkPurpose, boolean>>;
}

export type ClinicLinkConsentValidation =
  | { ok: true; purposes: Array<{ purpose: ClinicLinkPurpose; granted: true }>; termVersion: string; termSha256: string }
  | { ok: false; error: string };

/**
 * Valida o aceite vindo do cliente. Só a versão e as caixas vêm do corpo;
 * data, hash, base legal, clínica e identidade são do servidor/banco.
 * Só as caixas marcadas são enviadas (UX52-T6-01: opcional desmarcada não gera linha).
 */
export function validateClinicLinkConsent(input: ClinicLinkConsentInput): ClinicLinkConsentValidation {
  if (input.termVersion !== CLINIC_LINK_CONSENT_VERSION) {
    return { ok: false, error: "A versão do termo mudou. Recarregue a página e leia o termo atualizado." };
  }
  if (input.guardianDeclaration !== true) {
    return { ok: false, error: "Confirme que você é mãe, pai ou responsável legal pela criança." };
  }
  for (const k of Object.keys(input.purposes ?? {})) {
    if (!(CLINIC_LINK_PURPOSES as readonly string[]).includes(k)) return { ok: false, error: "Finalidade desconhecida." };
  }
  if (input.purposes?.[CLINIC_LINK_REQUIRED_PURPOSE] !== true) {
    return { ok: false, error: "Marque a primeira caixa para conectar com a clínica." };
  }
  const purposes = CLINIC_LINK_PURPOSES.filter((p) => input.purposes?.[p] === true).map((purpose) => ({
    purpose,
    granted: true as const,
  }));
  return { ok: true, purposes, termVersion: CLINIC_LINK_CONSENT_VERSION, termSha256: clinicLinkConsentTextSha256() };
}

/** Mensagem para a família a partir do código do banco. Nunca devolve o erro cru. */
export function clinicLinkErrorMessage(dbMessage: string | undefined): { status: number; message: string } {
  const m = dbMessage ?? "";
  if (m.includes("LINK_INVITE_INVALID")) return { status: 410, message: "Este convite não vale mais. Peça um novo à clínica." };
  if (m.includes("LINK_INVITE_OTHER_EMAIL"))
    return { status: 403, message: "Este convite foi enviado para outro e-mail. Entre com o e-mail que recebeu o convite." };
  if (m.includes("LINK_GUARDIAN_NOT_LEGAL"))
    return { status: 403, message: "Só o responsável legal cadastrado pela clínica pode aceitar este convite." };
  if (m.includes("LINK_NOT_CHILD_OWNER"))
    return { status: 403, message: "Só quem cadastrou a criança no app pode aceitar este convite." };
  if (m.includes("LINK_CHILD_ALREADY_LINKED") || m.includes("duplicate key"))
    return { status: 409, message: "Esta criança já está conectada a esta clínica." };
  if (m.includes("CONSENT_TERM_INVALID"))
    return { status: 409, message: "A versão do termo mudou. Recarregue a página e leia o termo atualizado." };
  if (m.includes("LINK_NOT_ACTIVE") || m.includes("LINK_NOT_FOUND") || m.includes("LINK_REVOKE_FORBIDDEN"))
    return { status: 404, message: "Conexão não encontrada." };
  return { status: 400, message: "Não foi possível concluir. Tente de novo." };
}
