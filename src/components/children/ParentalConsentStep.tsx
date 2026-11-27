// Etapa de consentimento do responsável (LGPD art. 14 §1: específico e em destaque).
// Nenhuma opção vem marcada. A finalidade de guarda é obrigatória para cadastrar.
import { useState } from "react";
import { Loader2 } from "lucide-react";
import {
  CONSENT_PURPOSES,
  PARENTAL_CONSENT_FULL_TEXT,
  PARENTAL_CONSENT_GUARDIAN_DECLARATION,
  PARENTAL_CONSENT_SUMMARY,
  PARENTAL_CONSENT_VERSION,
  PURPOSE_LABELS,
  REQUIRED_PURPOSE,
  type ConsentPurpose,
} from "@/lib/consent-terms";

export interface ParentalConsentValue {
  termVersion: string;
  guardianDeclaration: boolean;
  purposes: Record<ConsentPurpose, boolean>;
}

interface Props {
  childName: string;
  submitting?: boolean;
  onConfirm: (consent: ParentalConsentValue) => void;
}

const EMPTY: Record<ConsentPurpose, boolean> = {
  dados_saude_crianca: false,
  compartilhar_profissionais: false,
  compartilhar_link_externo: false,
  comunicacoes: false,
};

export function ParentalConsentStep({ childName, submitting, onConfirm }: Props) {
  const [guardian, setGuardian] = useState(false);
  const [purposes, setPurposes] = useState<Record<ConsentPurpose, boolean>>(EMPTY);
  const [showFull, setShowFull] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const confirm = () => {
    if (!guardian) {
      setError("Confirme que você é mãe, pai ou responsável legal pela criança.");
      return;
    }
    if (!purposes[REQUIRED_PURPOSE]) {
      setError("Para guardar os dados da criança no TEAmo, marque a primeira opção.");
      return;
    }
    setError(null);
    onConfirm({ termVersion: PARENTAL_CONSENT_VERSION, guardianDeclaration: true, purposes });
  };

  return (
    <div>
      <p className="mb-2 text-[13.5px] font-semibold" style={{ color: "#0F172A" }}>
        Sua autorização para os dados de {childName || "a criança"}
      </p>
      <ul className="mb-3 list-disc pl-5 text-[12.5px] leading-snug" style={{ color: "#374151" }}>
        {PARENTAL_CONSENT_SUMMARY.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>

      <button
        type="button"
        onClick={() => setShowFull((v) => !v)}
        aria-expanded={showFull}
        className="mb-3 min-h-11 text-[12.5px] font-semibold text-primary underline"
      >
        {showFull ? "Esconder o termo completo" : "Ler o termo completo"}
      </button>
      {showFull && (
        <pre
          className="mb-3 max-h-48 overflow-y-auto whitespace-pre-wrap rounded-xl bg-[#F6F7FB] p-3 text-[11.5px] leading-snug"
          style={{ color: "#374151", fontFamily: "inherit" }}
        >
          {PARENTAL_CONSENT_FULL_TEXT}
        </pre>
      )}

      <label className="mb-3 flex min-h-11 items-start gap-2 rounded-xl border border-[#E5E7EB] p-3">
        <input
          type="checkbox"
          checked={guardian}
          onChange={(e) => setGuardian(e.target.checked)}
          disabled={submitting}
          className="mt-0.5 h-5 w-5 flex-shrink-0"
        />
        <span className="text-[12.5px] font-semibold" style={{ color: "#0F172A" }}>
          {PARENTAL_CONSENT_GUARDIAN_DECLARATION}
        </span>
      </label>

      <fieldset className="mb-3">
        <legend className="mb-2 text-[12.5px] font-semibold" style={{ color: "#374151" }}>
          Eu autorizo:
        </legend>
        {CONSENT_PURPOSES.map((p) => (
          <label key={p} className="mb-2 flex min-h-11 items-start gap-2">
            <input
              type="checkbox"
              checked={purposes[p]}
              onChange={(e) => setPurposes((prev) => ({ ...prev, [p]: e.target.checked }))}
              disabled={submitting}
              className="mt-0.5 h-5 w-5 flex-shrink-0"
            />
            <span className="text-[12.5px]" style={{ color: "#374151" }}>
              <strong style={{ color: "#0F172A" }}>{PURPOSE_LABELS[p].title}</strong>
              <br />
              {PURPOSE_LABELS[p].detail}
            </span>
          </label>
        ))}
      </fieldset>

      {error && (
        <p role="alert" className="mb-2 text-xs text-red-500">
          {error}
        </p>
      )}

      <button
        type="button"
        onClick={confirm}
        disabled={submitting}
        className="flex h-[50px] w-full items-center justify-center gap-2 rounded-xl bg-primary text-[15px] font-bold text-white disabled:cursor-not-allowed disabled:opacity-60"
      >
        {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
        Concordar e cadastrar
      </button>
      <p className="mt-2 text-[11px]" style={{ color: "#9CA3AF" }}>
        Versão do termo: {PARENTAL_CONSENT_VERSION}. Você pode mudar essas escolhas no seu perfil.
      </p>
    </div>
  );
}
