// R4-D · Lista de alertas do plano no "Hoje" da coordenação (PRD 50 F1-07).
// Encaixe da parte B em clinica.index.tsx: <AlertasConvenioBlock clinicId={...} />. // encaixe D
// Abrir a tela N vezes não grava nem duplica nada: a leitura é só GET
// (getInsuranceAlertsServer) e as tarefas vêm do job diário.
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, CalendarClock, Link2 } from "lucide-react";
import { authHeaders } from "@/lib/auth-headers";
import { getInsuranceAlertsServer } from "@/lib/clinic-insurance.functions";
import type { InsuranceAlert } from "@/types/clinic-financial";

const WARNING = { text: "#B45309", bg: "#FFFBEB", border: "#FDE68A" };

export interface AlertasConvenioListProps {
  alerts: InsuranceAlert[];
  onAction?: (alert: InsuranceAlert) => void;
  /** Limite visível; o resto fica atrás de "Ver todos". */
  max?: number;
  onSeeAll?: () => void;
}

/** Lista pura (sem rede): útil para teste e para a tela de Convênios. */
export function AlertasConvenioList({
  alerts,
  onAction,
  max = 6,
  onSeeAll,
}: AlertasConvenioListProps) {
  if (alerts.length === 0) {
    return <p className="text-sm text-gray-600">Nenhum alerta do plano hoje.</p>;
  }
  const shown = alerts.slice(0, max);
  return (
    <>
      <ul className="flex flex-col gap-2" aria-label="Alertas do plano de saúde">
        {shown.map((a) => (
          <li
            key={a.key}
            className="flex items-start justify-between gap-3 rounded-lg px-3 py-2 flex-wrap"
            style={
              a.severity === "urgente"
                ? { background: WARNING.bg, border: `1px solid ${WARNING.border}` }
                : { background: "#FAFAFA", border: "0.5px solid #E5E7EB" }
            }
          >
            <div className="flex items-start gap-2 min-w-0">
              {a.action === "ligar_autorizacao" ? (
                <Link2 size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-gray-500" />
              ) : a.severity === "urgente" ? (
                <AlertTriangle
                  size={16}
                  aria-hidden="true"
                  className="mt-0.5 shrink-0"
                  style={{ color: WARNING.text }}
                />
              ) : (
                <CalendarClock
                  size={16}
                  aria-hidden="true"
                  className="mt-0.5 shrink-0 text-gray-500"
                />
              )}
              <div className="min-w-0">
                <p className="text-sm font-semibold text-gray-900">{a.title}</p>
                <p className="text-xs text-gray-700">{a.detail}</p>
              </div>
            </div>
            {onAction && (
              <button
                type="button"
                onClick={() => onAction(a)}
                aria-label={`${a.actionLabel}: ${a.title}`}
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
              >
                {a.actionLabel}
              </button>
            )}
          </li>
        ))}
      </ul>
      {alerts.length > shown.length && onSeeAll && (
        <button
          type="button"
          onClick={onSeeAll}
          className="mt-2 inline-flex min-h-[44px] items-center px-2 text-sm font-semibold text-indigo-700 underline-offset-2 hover:underline"
        >
          Ver todos os {alerts.length} alertas
        </button>
      )}
    </>
  );
}

export interface AlertasConvenioBlockProps {
  clinicId: string;
  onAction?: (alert: InsuranceAlert) => void;
  onSeeAll?: () => void;
}

export function AlertasConvenioBlock({ clinicId, onAction, onSeeAll }: AlertasConvenioBlockProps) {
  const getAlerts = useServerFn(getInsuranceAlertsServer);
  const q = useQuery({
    queryKey: ["clinic-insurance-alerts", clinicId],
    queryFn: async () => getAlerts({ data: { clinicId }, headers: await authHeaders() }),
    staleTime: 60_000,
  });

  return (
    <section aria-labelledby="alertas-convenio-titulo" className="flex flex-col gap-2">
      <h2 id="alertas-convenio-titulo" className="text-base font-semibold text-gray-900">
        Plano de saúde
      </h2>
      {q.isLoading && <p className="text-sm text-gray-600">Carregando alertas do plano...</p>}
      {q.isError && (
        <p role="alert" className="text-sm text-gray-800">
          Não conseguimos carregar os alertas do plano. Tente de novo.
        </p>
      )}
      {q.data && !q.data.ok && (
        <p role="alert" className="text-sm text-gray-800">
          {q.data.error}
        </p>
      )}
      {q.data && q.data.ok && (
        <AlertasConvenioList alerts={q.data.alerts} onAction={onAction} onSeeAll={onSeeAll} />
      )}
    </section>
  );
}

export default AlertasConvenioBlock;
