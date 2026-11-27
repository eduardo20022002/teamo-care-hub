import {
  COBERTURA_ETIQUETA,
  ESPECIALIDADE_ROTULO,
  LOCAL_ROTULO,
  STATUS_CLINICA,
  type Especialidade,
  type SituacaoCobertura,
  type StatusSessao,
} from "./glossario";
import type { SessaoClinica } from "./dadosDaClinica";
import { PresencaAcoes, type AlterarStatus } from "./PresencaAcoes";
import { mostraBotoesDePresenca } from "./presenca";

export type Etiqueta = { texto: string; tom: "neutro" | "atencao" | "ok" };

/** Etiquetas da sessão: sempre texto (cor nunca sozinha), doc 52 T7. */
export function etiquetasDaSessao(s: SessaoClinica, hoje: string): Etiqueta[] {
  const out: Etiqueta[] = [];
  if (s.status !== "agendada") {
    out.push({
      texto: STATUS_CLINICA[s.status as StatusSessao] ?? s.status,
      tom: s.status === "realizada" ? "ok" : "neutro",
    });
  } else if (s.session_date < hoje) {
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

export function localDaSessao(
  s: SessaoClinica,
  nomeDaSala: (id: string | null) => string | null,
): string {
  const local = s.location ?? "clinica";
  if (local !== "clinica") return LOCAL_ROTULO[local];
  return nomeDaSala(s.room_id) ?? "Clínica";
}

export function LinhaSessao({
  sessao,
  hoje,
  nomeProfissional,
  nomeDaSala,
  podePresenca,
  alterarStatus,
  onAlterada,
}: {
  sessao: SessaoClinica;
  hoje: string;
  nomeProfissional: string | null;
  nomeDaSala: (id: string | null) => string | null;
  podePresenca: boolean;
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
      <div className="flex items-start gap-3">
        <span className="w-14 shrink-0 text-base font-semibold tabular-nums text-gray-900">
          {sessao.start_time.slice(0, 5)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-base font-semibold text-gray-900 break-words">
            {sessao.patient_name}
            {detalhe && <span className="font-normal text-gray-700"> - {detalhe}</span>}
          </p>
          <p className="text-sm text-gray-700">{localDaSessao(sessao, nomeDaSala)}</p>
          {etiquetas.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1.5">
              {etiquetas.map((e) => (
                <EtiquetaSessao key={e.texto} e={e} />
              ))}
            </div>
          )}
        </div>
      </div>
      {podePresenca && mostraBotoesDePresenca(sessao, hoje) && (
        <PresencaAcoes sessao={sessao} alterarStatus={alterarStatus} onAlterada={onAlterada} />
      )}
    </li>
  );
}
