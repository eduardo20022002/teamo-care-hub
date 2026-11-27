// R4-D · Aviso "Sem cobertura" antes de salvar o agendamento (doc 52 T8, DX-05;
// PRD 50 F1-06). Não bloqueia: dá as saídas e a recepção decide.
// Encaixe da parte B no formulário "Novo agendamento". // encaixe D
// Saídas: aguardando liberação (padrão), só as cobertas, outra autorização,
// sem cobertura com motivo, particular com o aceite do responsável; e Voltar.
import { useId, useState } from "react";
import { AlertTriangle } from "lucide-react";
import type { AuthorizationOption, PrivateAgreementChannel } from "@/types/clinic-financial";
import { PRIVATE_AGREEMENT_CHANNEL_LABELS } from "@/types/clinic-financial";
import { formatDateBR, formatSaldo, specialtyLabel } from "@/lib/clinic-insurance.rules";

export type AvisoCoberturaEscolha =
  | { choice: "pendente_autorizacao"; note?: string }
  | { choice: "so_cobertas" }
  | { choice: "outra_autorizacao"; authorizationId: string }
  | { choice: "sem_cobertura"; reason: string }
  | {
      choice: "particular";
      /** patient_guardians.id do responsável FINANCEIRO cadastrado. */
      guardianId: string;
      /** ISO com fuso: quando o responsável aceitou (antes da sessão). */
      agreedAt: string;
      channel: PrivateAgreementChannel;
      reason: string;
    };

export interface AvisoCoberturaProps {
  warning: { title: string; text: string; uncoveredDates: string[]; coveredCount: number };
  /** Outras autorizações válidas que a recepção pode escolher. */
  options?: AuthorizationOption[];
  /**
   * Responsáveis FINANCEIROS cadastrados (listFinancialGuardiansServer). Sem
   * nenhum, o particular não pode ser marcado: não há campo livre.
   */
  guardians?: { id: string; name: string }[];
  busy?: boolean;
  onConfirm: (escolha: AvisoCoberturaEscolha) => void;
  onCancel: () => void;
}

const WARNING = { text: "#B45309", bg: "#FFFBEB", border: "#FDE68A" };

/** Pode continuar? Devolve o motivo quando não pode (o botão mostra). */
export function avisoCoberturaBloqueio(
  choice: string,
  fields: {
    reason?: string;
    authorizationId?: string;
    agreed?: boolean;
    guardianId?: string;
    guardians?: { id: string }[];
    agreedAt?: string;
    channel?: string;
    now?: Date;
  },
): string | null {
  if (choice === "sem_cobertura" && !fields.reason?.trim())
    return "Escreva o motivo para continuar.";
  if (choice === "outra_autorizacao" && !fields.authorizationId) return "Escolha a autorização.";
  if (choice === "particular") {
    if (!fields.guardians || fields.guardians.length === 0)
      return "Cadastre o responsável financeiro na ficha da criança antes de marcar particular.";
    if (!fields.agreed) return "Confirme que o responsável financeiro concordou em pagar.";
    if (!fields.guardianId || !fields.guardians.some((g) => g.id === fields.guardianId))
      return "Escolha o responsável financeiro que concordou.";
    if (!fields.agreedAt) return "Informe quando o responsável concordou.";
    const at = new Date(fields.agreedAt);
    if (Number.isNaN(at.getTime())) return "Informe quando o responsável concordou.";
    if (at.getTime() > (fields.now ?? new Date()).getTime())
      return "A data do aceite não pode estar no futuro.";
    if (!fields.channel) return "Informe como o responsável concordou.";
    if ((fields.reason?.trim().length ?? 0) < 3) return "Escreva o motivo do particular.";
  }
  return null;
}

/** "2026-11-27T10:30" (campo datetime-local, hora de Brasília) -> ISO com fuso. */
export function localDateTimeToIso(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return "";
  return `${value}:00-03:00`;
}

export function AvisoCobertura({
  warning,
  options = [],
  guardians = [],
  busy,
  onConfirm,
  onCancel,
}: AvisoCoberturaProps) {
  const uid = useId();
  const total = warning.uncoveredDates.length + warning.coveredCount;
  const [choice, setChoice] = useState<string>("pendente_autorizacao");
  const [note, setNote] = useState("");
  const [reason, setReason] = useState("");
  const [authorizationId, setAuthorizationId] = useState<string>("");
  const [agreed, setAgreed] = useState(false);
  const [guardianId, setGuardianId] = useState("");
  const [agreedAt, setAgreedAt] = useState("");
  const [channel, setChannel] = useState<PrivateAgreementChannel | "">("");

  const blocked = avisoCoberturaBloqueio(choice, {
    reason,
    authorizationId,
    agreed,
    guardianId,
    guardians,
    agreedAt: localDateTimeToIso(agreedAt),
    channel,
  });

  const opts: { value: string; label: string; help?: string }[] = [
    {
      value: "pendente_autorizacao",
      label: "Marcar como aguardando liberação do plano",
      help: "Ficam na agenda com aviso. Quando a renovação for cadastrada, elas passam a contar nela.",
    },
  ];
  if (warning.coveredCount > 0 && warning.coveredCount < total) {
    opts.push({ value: "so_cobertas", label: `Marcar só as ${warning.coveredCount} cobertas` });
  }
  if (options.length > 0)
    opts.push({ value: "outra_autorizacao", label: "Usar outra autorização" });
  opts.push({
    value: "sem_cobertura",
    label: "Marcar como sem cobertura",
    help: "Precisa de um motivo.",
  });
  opts.push({
    value: "particular",
    label: "Marcar como particular",
    help: "Só com o aceite do responsável financeiro.",
  });

  function confirm() {
    if (blocked || busy) return;
    if (choice === "pendente_autorizacao") onConfirm({ choice, note: note.trim() || undefined });
    else if (choice === "so_cobertas") onConfirm({ choice });
    else if (choice === "outra_autorizacao") onConfirm({ choice, authorizationId });
    else if (choice === "sem_cobertura") onConfirm({ choice, reason: reason.trim() });
    else
      onConfirm({
        choice: "particular",
        guardianId,
        agreedAt: localDateTimeToIso(agreedAt),
        channel: channel as PrivateAgreementChannel,
        reason: reason.trim(),
      });
  }

  const titleId = `${uid}-titulo`;
  const field =
    "w-full min-h-[44px] rounded-lg border border-gray-300 px-3 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600";

  return (
    <section
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={`${uid}-texto`}
      className="rounded-lg p-4 flex flex-col gap-3"
      style={{ background: WARNING.bg, border: `1px solid ${WARNING.border}` }}
    >
      <div className="flex items-start gap-2">
        <AlertTriangle
          size={18}
          aria-hidden="true"
          style={{ color: WARNING.text }}
          className="mt-0.5 shrink-0"
        />
        <div>
          <h3 id={titleId} className="text-sm font-semibold" style={{ color: WARNING.text }}>
            {warning.title}
          </h3>
          <p id={`${uid}-texto`} className="text-sm text-gray-800">
            {warning.text}
          </p>
          {warning.uncoveredDates.length > 0 && warning.uncoveredDates.length <= 8 && (
            <p className="text-xs text-gray-700 mt-1">
              {warning.uncoveredDates.length === 1 ? "Data: " : "Datas: "}
              {warning.uncoveredDates.map(formatDateBR).join(", ")}
            </p>
          )}
        </div>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="sr-only">O que fazer com as sessões sem cobertura</legend>
        {opts.map((o) => (
          <label
            key={o.value}
            className="flex items-start gap-3 rounded-lg border bg-white px-3 py-2 min-h-[44px] cursor-pointer"
            style={{ borderColor: choice === o.value ? "#4F46E5" : "#E5E7EB" }}
          >
            <input
              type="radio"
              name={`${uid}-escolha`}
              value={o.value}
              checked={choice === o.value}
              onChange={() => setChoice(o.value)}
              className="mt-1 h-5 w-5 accent-indigo-600"
            />
            <span className="flex flex-col">
              <span className="text-sm font-medium text-gray-900">{o.label}</span>
              {o.help && <span className="text-xs text-gray-600">{o.help}</span>}
            </span>
          </label>
        ))}
      </fieldset>

      {choice === "outra_autorizacao" && (
        <label className="flex flex-col gap-1 text-sm text-gray-800">
          Autorização
          <select
            className={field}
            value={authorizationId}
            onChange={(e) => setAuthorizationId(e.target.value)}
          >
            <option value="">Escolha</option>
            {options.map((o) => (
              <option key={o.authorizationId} value={o.authorizationId}>
                {specialtyLabel(o.specialty)}:{" "}
                {formatSaldo(o.sessionsRemaining, o.sessionsAuthorized)}, até{" "}
                {formatDateBR(o.validUntil)}
              </option>
            ))}
          </select>
        </label>
      )}

      {choice === "sem_cobertura" && (
        <label className="flex flex-col gap-1 text-sm text-gray-800">
          Motivo
          <textarea
            className="w-full min-h-[44px] rounded-lg border border-gray-300 px-3 py-2 text-sm"
            maxLength={300}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Ex.: renovação pedida em 20/11"
          />
        </label>
      )}

      {choice === "particular" && guardians.length === 0 && (
        <p className="text-sm text-gray-800">
          Não há responsável financeiro cadastrado na ficha da criança. Cadastre antes de marcar
          como particular.
        </p>
      )}

      {choice === "particular" && guardians.length > 0 && (
        <div className="flex flex-col gap-2">
          <label className="flex items-start gap-3 min-h-[44px] text-sm text-gray-900">
            <input
              type="checkbox"
              className="mt-1 h-5 w-5 accent-indigo-600"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
            />
            O responsável financeiro concordou, antes da sessão, em pagar estas sessões como
            particular (tabela particular vigente da clínica)
          </label>
          <label className="flex flex-col gap-1 text-sm text-gray-800">
            Quem concordou
            <select
              className={field}
              value={guardianId}
              onChange={(e) => setGuardianId(e.target.value)}
            >
              <option value="">Escolha</option>
              {guardians.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm text-gray-800">
            Quando
            <input
              type="datetime-local"
              className={field}
              value={agreedAt}
              onChange={(e) => setAgreedAt(e.target.value)}
            />
          </label>
          <label className="flex flex-col gap-1 text-sm text-gray-800">
            Como
            <select
              className={field}
              value={channel}
              onChange={(e) => setChannel(e.target.value as PrivateAgreementChannel)}
            >
              <option value="">Escolha</option>
              {(Object.keys(PRIVATE_AGREEMENT_CHANNEL_LABELS) as PrivateAgreementChannel[]).map(
                (c) => (
                  <option key={c} value={c}>
                    {PRIVATE_AGREEMENT_CHANNEL_LABELS[c]}
                  </option>
                ),
              )}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm text-gray-800">
            Motivo
            <textarea
              className="w-full min-h-[44px] rounded-lg border border-gray-300 px-3 py-2 text-sm"
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Ex.: plano não cobre esta terapia"
            />
          </label>
        </div>
      )}

      {choice === "pendente_autorizacao" && (
        <label className="flex flex-col gap-1 text-sm text-gray-800">
          Observação (opcional)
          <input
            className={field}
            value={note}
            maxLength={300}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Ex.: renovação pedida em 20/11"
          />
        </label>
      )}

      <div className="flex gap-2 flex-wrap">
        <button
          type="button"
          onClick={confirm}
          aria-disabled={!!blocked || busy}
          disabled={!!blocked || busy}
          className="inline-flex min-h-[44px] items-center px-4 rounded-lg bg-indigo-600 text-white text-sm font-semibold disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
        >
          Continuar
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex min-h-[44px] items-center px-4 rounded-lg border border-gray-300 bg-white text-gray-800 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
        >
          Voltar
        </button>
      </div>
      {blocked && (
        <p className="text-xs text-gray-700" aria-live="polite">
          {blocked}
        </p>
      )}
    </section>
  );
}

export default AvisoCobertura;
