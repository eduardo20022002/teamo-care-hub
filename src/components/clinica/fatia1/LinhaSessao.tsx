import { Ban, CheckCircle2, Clock, XCircle } from "lucide-react";
import {
  COBERTURA_ETIQUETA,
  ESPECIALIDADE_ROTULO,
  LOCAL_ROTULO,
  type Especialidade,
  type SituacaoCobertura,
} from "./glossario";
import type { SessaoClinica } from "./dadosDaClinica";
import { PresencaAcoes, type AlterarStatus } from "./PresencaAcoes";
import { mostraBotoesDePresenca } from "./presenca";
import { linhaDeStatus } from "./agendaVisao";
import type { PapelClinica } from "./papeis";

export type Etiqueta = { texto: string; tom: "neutro" | "atencao" | "ok" };

type SessaoEtiquetavel = Pick<
  SessaoClinica,
  "status" | "session_date" | "session_type" | "coverage_status" | "family_confirmation"
>;

/**
 * Etiquetas da sessão: sempre texto (cor nunca sozinha), doc 52 T7. O status
 * fica escrito na linha "08:00 · 50 min · Agendada" (linhaDeStatus).
 */
export function etiquetasDaSessao(s: SessaoEtiquetavel, hoje: string): Etiqueta[] {
  const out: Etiqueta[] = [];
  if (s.status === "agendada" && s.session_date < hoje) {
    out.push({ texto: "Presença não marcada", tom: "atencao" });
  }
  if (s.session_type === "reposicao") out.push({ texto: "Reposição", tom: "neutro" });
  const cobertura = s.coverage_status
    ? COBERTURA_ETIQUETA[s.coverage_status as SituacaoCobertura]
    : null;
  if (cobertura)
    out.push({ texto: cobertura, tom: cobertura === "Particular" ? "neutro" : "atencao" });
  if (s.family_confirmation === "confirmada")
    out.push({ texto: "Confirmada pela família", tom: "ok" });
  if (s.family_confirmation === "nao_vai")
    out.push({ texto: "Família avisou falta", tom: "atencao" });
  return out;
}

const TOM: Record<Etiqueta["tom"], React.CSSProperties> = {
  neutro: { background: "#F1F3F5", color: "#343A40" },
  atencao: { background: "#FFFBEB", color: "#B45309" },
  ok: { background: "#DCFCE7", color: "#15803D" },
};

export function EtiquetaSessao({ e }: { e: Etiqueta }) {
  return (
    <span
      className="inline-flex items-center rounded-full px-2.5 py-0.5 text-sm font-medium"
      style={TOM[e.tom]}
    >
      {e.texto}
    </span>
  );
}

/** Ícone de apoio do status (o texto vem sempre ao lado; o ícone é aria-hidden). */
export function IconeDoStatus({ status }: { status: string }) {
  const props = { size: 16, "aria-hidden": true, className: "shrink-0" } as const;
  if (status === "realizada") return <CheckCircle2 {...props} color="#15803D" />;
  if (status === "falta_justificada" || status === "falta_nao_justificada")
    return <XCircle {...props} color="#B45309" />;
  if (status === "cancelada_clinica" || status === "cancelada_terapeuta")
    return <Ban {...props} color="#5C636A" />;
  return <Clock {...props} color="#4F46E5" />;
}

/** Linha "08:00 · 50 min · Agendada", com ícone de apoio. */
export function StatusDaSessao({
  sessao,
  className = "text-sm text-gray-700",
}: {
  sessao: Pick<SessaoClinica, "start_time" | "duration_minutes" | "status">;
  className?: string;
}) {
  return (
    <span className={`inline-flex items-center gap-1.5 tabular-nums ${className}`}>
      <IconeDoStatus status={sessao.status} />
      {linhaDeStatus(sessao.start_time, sessao.duration_minutes, sessao.status)}
    </span>
  );
}

/**
 * Onde a sessão acontece, em texto: nome da sala ("Sala 2"), "Sala não
 * informada" ou o local fora da clínica. Nunca o ID da sala.
 */
export function localDaSessao(
  s: Pick<SessaoClinica, "location" | "room_id" | "room_name">,
  nomeDaSala?: (id: string | null) => string | null,
): string {
  const local = s.location ?? "clinica";
  if (local !== "clinica") return LOCAL_ROTULO[local];
  return s.room_name?.trim() || nomeDaSala?.(s.room_id) || "Sala não informada";
}

export function LinhaSessao({
  sessao,
  hoje,
  nomeProfissional,
  nomeDaSala,
  podePresenca,
  papel,
  alterarStatus,
  onAlterada,
}: {
  sessao: SessaoClinica;
  hoje: string;
  nomeProfissional: string | null;
  nomeDaSala?: (id: string | null) => string | null;
  podePresenca: boolean;
  papel?: PapelClinica | null;
  alterarStatus: AlterarStatus;
  onAlterada: () => void;
}) {
  const esp = sessao.specialty
    ? (ESPECIALIDADE_ROTULO[sessao.specialty as Especialidade] ?? null)
    : null;
  const detalhe = [esp, nomeProfissional].filter(Boolean).join(", ");
  const etiquetas = etiquetasDaSessao(sessao, hoje);
  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="min-w-0">
        <p className="break-words text-base font-semibold text-gray-900">
          {sessao.patient_name}
          {detalhe && <span className="font-normal text-gray-700"> - {detalhe}</span>}
        </p>
        <StatusDaSessao sessao={sessao} className="text-base text-gray-900" />
        <p className="text-sm text-gray-700">{localDaSessao(sessao, nomeDaSala)}</p>
        {etiquetas.length > 0 && (
          <div className="mt-1 flex flex-wrap gap-1.5">
            {etiquetas.map((e) => (
              <EtiquetaSessao key={e.texto} e={e} />
            ))}
          </div>
        )}
      </div>
      {podePresenca && mostraBotoesDePresenca(sessao, hoje) && (
        <PresencaAcoes
          sessao={sessao}
          papel={papel}
          alterarStatus={alterarStatus}
          onAlterada={onAlterada}
        />
      )}
    </li>
  );
}
