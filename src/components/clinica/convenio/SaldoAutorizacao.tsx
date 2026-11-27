// R4-D · Cartão de autorização com saldo e validade (doc 52 T16; PRD 50 F1-06).
// Encaixe da parte B: ficha do paciente (variant="cartao") e formulário de
// agendamento (variant="linha", "Plano: 5 de 8 restantes"). // encaixe D
// Sem valores em reais, sem número de guia; senha só mascarada.
// Cor de atenção: âmbar (token warning do doc 52), nunca vermelho para a família.
import { useEffect, useState } from "react";
import { RefreshCw, History, Eye } from "lucide-react";
import type { AuthorizationBalance } from "@/types/clinic-financial";
import {
  daysBetween,
  formatDateBR,
  formatSaldo,
  specialtyLabel,
} from "@/lib/clinic-insurance.rules";
import { todayISODate } from "@/lib/date";

export interface SaldoAutorizacaoProps {
  balance: AuthorizationBalance;
  variant?: "cartao" | "linha";
  /** Mostra os botões só para quem pode renovar (coordenação e faturamento). */
  onRenew?: (authorizationId: string) => void;
  onHistory?: (authorizationId: string) => void;
  /**
   * "Mostrar" a senha inteira (coordenação e faturamento; o servidor audita
   * cada clique). Chame revealAuthorizationPasswordServer e devolva a senha,
   * ou null se falhar. Só aparece quando balance.canRevealPassword.
   */
  onRevealPassword?: (authorizationId: string) => Promise<string | null>;
  today?: string;
}

/** Quanto tempo a senha revelada fica na tela. */
export const REVEAL_SECONDS = 30;

/** Linha da senha por papel (REVISAO-CONVENIOS §3.2). */
export function SenhaAutorizacao({
  balance: b,
  onRevealPassword,
}: {
  balance: AuthorizationBalance;
  onRevealPassword?: SaldoAutorizacaoProps["onRevealPassword"];
}) {
  const [shown, setShown] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!shown) return;
    const t = setTimeout(() => setShown(null), REVEAL_SECONDS * 1000);
    return () => clearTimeout(t);
  }, [shown]);

  if (!b.passwordMasked) {
    // Terapeuta e família: nunca a senha, só se há senha cadastrada.
    return (
      <p className="text-xs text-gray-500">Senha cadastrada: {b.hasPassword ? "sim" : "não"}</p>
    );
  }
  const canReveal = b.canRevealPassword && !!onRevealPassword;
  return (
    <div className="flex items-center gap-2 flex-wrap">
      <p className="text-xs text-gray-500">
        Senha <span className="font-mono">{shown ?? b.passwordMasked}</span>
      </p>
      {canReveal && !shown && (
        <button
          type="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              setShown(await onRevealPassword!(b.authorizationId));
            } finally {
              setBusy(false);
            }
          }}
          aria-label="Mostrar a senha inteira por 30 segundos"
          className="inline-flex min-h-[44px] min-w-[44px] items-center gap-1 px-3 rounded-lg border border-gray-300 bg-white text-xs font-semibold text-gray-800 hover:bg-gray-50 disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
        >
          <Eye size={14} aria-hidden="true" />
          Mostrar
        </button>
      )}
      {shown && (
        <span className="text-xs text-gray-500" aria-live="polite">
          Some em {REVEAL_SECONDS} s
        </span>
      )}
    </div>
  );
}

const WARNING = { text: "#B45309", bg: "#FFFBEB", border: "#FDE68A" };

/** Rótulo do selo, calculado pela data e pelo saldo (doc 52 T16). */
export function situationLabel(
  b: AuthorizationBalance,
  today: string = todayISODate(),
): { label: string; warn: boolean } {
  const days = daysBetween(today, b.validUntil);
  if (b.renewedBy) return { label: "Renovada", warn: false };
  if (b.status === "encerrada") return { label: "Encerrada", warn: false };
  if (b.status === "negada") return { label: "Negada", warn: true };
  if (b.status === "cancelada") return { label: "Cancelada", warn: false };
  if (b.status === "solicitada") return { label: "Pedida", warn: false };
  if (days < 0) return { label: "Vencida", warn: true };
  if (b.sessionsRemaining <= 0) return { label: "Sessões esgotadas", warn: true };
  if (days === 0) return { label: "Vence hoje", warn: true };
  if (days <= 15) return { label: `Vence em ${days} ${days === 1 ? "dia" : "dias"}`, warn: true };
  return { label: "Liberada", warn: false };
}

export function SaldoAutorizacao({
  balance: b,
  variant = "cartao",
  onRenew,
  onHistory,
  onRevealPassword,
  today,
}: SaldoAutorizacaoProps) {
  const t = today ?? todayISODate();
  const terapia = specialtyLabel(b.specialty);
  const saldo = formatSaldo(b.sessionsRemaining, b.sessionsAuthorized);
  const sit = situationLabel(b, t);
  const pct =
    b.sessionsAuthorized > 0
      ? Math.min(100, Math.round((b.sessionsDone / b.sessionsAuthorized) * 100))
      : 0;

  if (variant === "linha") {
    return (
      <p className="text-sm text-gray-700" aria-live="polite">
        <span className="font-semibold">Plano:</span> {saldo} de {terapia}, válida até{" "}
        {formatDateBR(b.validUntil)}
        {sit.warn && (
          <span
            className="ml-2 inline-flex items-center rounded-full px-2 py-0.5 text-xs font-semibold"
            style={{
              color: WARNING.text,
              background: WARNING.bg,
              border: `1px solid ${WARNING.border}`,
            }}
          >
            {sit.label}
          </span>
        )}
      </p>
    );
  }

  const titleId = `saldo-${b.authorizationId}`;
  return (
    <section
      aria-labelledby={titleId}
      className="rounded-lg p-4 flex flex-col gap-3"
      style={{ border: "0.5px solid #E5E7EB", background: "#FAFAFA" }}
    >
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <h3 id={titleId} className="text-sm font-semibold text-gray-900">
            {terapia}
          </h3>
          <p className="text-xs text-gray-500">{b.insurancePlan}</p>
        </div>
        <span
          className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold"
          style={
            sit.warn
              ? {
                  color: WARNING.text,
                  background: WARNING.bg,
                  border: `1px solid ${WARNING.border}`,
                }
              : { color: "#4F46E5", background: "#EEF2FF" }
          }
        >
          {sit.label}
        </span>
      </div>

      <div className="flex flex-col gap-1">
        <p className="text-base font-semibold text-gray-900">{saldo}</p>
        <div
          role="progressbar"
          aria-label={`Sessões de ${terapia} usadas`}
          aria-valuemin={0}
          aria-valuemax={b.sessionsAuthorized}
          aria-valuenow={Math.min(b.sessionsDone, b.sessionsAuthorized)}
          aria-valuetext={`${b.sessionsDone} de ${b.sessionsAuthorized} usadas`}
          className="h-1.5 bg-gray-200 rounded-full overflow-hidden"
        >
          <div
            className="h-full rounded-full"
            style={{ width: `${pct}%`, background: pct >= 90 ? "#D97706" : "#4F46E5" }}
          />
        </div>
        <p className="text-xs text-gray-600">Válida até {formatDateBR(b.validUntil)}</p>
        {b.sessionsOver > 0 && (
          <p className="text-xs font-semibold" style={{ color: WARNING.text }}>
            {b.sessionsOver === 1
              ? "1 sessão passou do autorizado e não pode ser cobrada do plano."
              : `${b.sessionsOver} sessões passaram do autorizado e não podem ser cobradas do plano.`}
          </p>
        )}
        {b.sessionsOver === 0 && b.remainingAfterScheduled < 0 && (
          <p className="text-xs" style={{ color: WARNING.text }}>
            Há mais sessões marcadas do que o plano liberou.
          </p>
        )}
        <SenhaAutorizacao balance={b} onRevealPassword={onRevealPassword} />
      </div>

      {(onRenew || onHistory) && (
        <div className="flex gap-2 flex-wrap">
          {onRenew && !b.renewedBy && (
            <button
              type="button"
              onClick={() => onRenew(b.authorizationId)}
              aria-label={`Renovar autorização de ${terapia}`}
              className="inline-flex min-h-[44px] items-center gap-1.5 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              <RefreshCw size={14} aria-hidden="true" />
              Renovar
            </button>
          )}
          {onHistory && (
            <button
              type="button"
              onClick={() => onHistory(b.authorizationId)}
              aria-label={`Ver histórico da autorização de ${terapia}`}
              className="inline-flex min-h-[44px] items-center gap-1.5 px-4 rounded-lg border border-gray-300 bg-white hover:bg-gray-50 text-gray-800 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              <History size={14} aria-hidden="true" />
              Ver histórico
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export default SaldoAutorizacao;
