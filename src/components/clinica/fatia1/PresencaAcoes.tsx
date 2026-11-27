import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { authHeaders } from "@/lib/auth-headers";
import { updateSessionStatusServer } from "@/lib/clinic-agenda.functions";
import { STATUS_CLINICA, type StatusSessao } from "./glossario";
import {
  avisoDaMarca,
  DESFAZER_MS,
  motivoDaMarca,
  MOTIVOS_FALTA_AVISADA,
  type MotivoFalta,
  nomeAcessivelFaltou,
  nomeAcessivelVeio,
  statusDaMarca,
  type MarcaPresenca,
} from "./presenca";

export type SessaoParaPresenca = {
  id: string;
  patient_name: string;
  start_time: string;
  status: string;
};

type Fase =
  | { tipo: "pronto" }
  | { tipo: "perguntando" }
  | { tipo: "motivo" }
  | { tipo: "salvando"; marca: MarcaPresenca | "desfazer" }
  | { tipo: "marcado"; marca: MarcaPresenca; podeDesfazer: boolean };

export type AlterarStatus = (input: {
  sessionId: string;
  status: StatusSessao;
  absenceReasonCode?: string;
  absenceNotifiedBy?: string | null;
}) => Promise<{ ok: boolean; error?: string }>;

/** Liga o componente à ServerFn existente (updateSessionStatusServer). */
export function useAlterarStatus(): AlterarStatus {
  const update = useServerFn(updateSessionStatusServer);
  return async (input) => {
    // Os campos de motivo vão junto: hoje o validador da ServerFn os descarta;
    // com a ServerFn da parte A eles passam a ser gravados (ver LEIA-ME).
    const data = { ...input } as {
      sessionId: string;
      status: Exclude<StatusSessao, "cancelada_terapeuta">;
    };
    return update({ data, headers: await authHeaders() });
  };
}

/**
 * Presença em 1 toque e falta em 2, com "Desfazer" por 10 s (doc 52, T9).
 * Nunca mostra "Veio" sem ter salvo: a etiqueta só aparece depois da resposta
 * do servidor; se falhar, volta aos botões com a mensagem de erro.
 */
export function PresencaAcoes({
  sessao,
  alterarStatus,
  onAlterada,
  desfazerMs = DESFAZER_MS,
}: {
  sessao: SessaoParaPresenca;
  alterarStatus: AlterarStatus;
  onAlterada?: (status: StatusSessao) => void;
  desfazerMs?: number;
}) {
  const [fase, setFase] = useState<Fase>({ tipo: "pronto" });
  const [anuncio, setAnuncio] = useState("");
  const [erro, setErro] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const marcar = async (marca: MarcaPresenca, motivo?: MotivoFalta) => {
    setErro("");
    setFase({ tipo: "salvando", marca });
    const status = statusDaMarca(marca);
    let res: { ok: boolean; error?: string };
    try {
      res = await alterarStatus({
        sessionId: sessao.id,
        status,
        ...(motivoDaMarca(marca, motivo) ?? {}),
      });
    } catch {
      res = { ok: false };
    }
    if (!res.ok) {
      setFase({ tipo: "pronto" });
      setErro("Não conseguimos marcar. Tente de novo.");
      setAnuncio("Não conseguimos marcar. Tente de novo.");
      return;
    }
    setFase({ tipo: "marcado", marca, podeDesfazer: true });
    setAnuncio(`${avisoDaMarca(marca)} ${sessao.patient_name}: ${STATUS_CLINICA[status]}.`);
    timer.current = setTimeout(() => {
      setFase((f) => (f.tipo === "marcado" ? { ...f, podeDesfazer: false } : f));
      onAlterada?.(status);
    }, desfazerMs);
  };

  const desfazer = async () => {
    if (timer.current) clearTimeout(timer.current);
    const anterior = fase;
    setFase({ tipo: "salvando", marca: "desfazer" });
    let res: { ok: boolean };
    try {
      res = await alterarStatus({ sessionId: sessao.id, status: "agendada" });
    } catch {
      res = { ok: false };
    }
    if (!res.ok) {
      setFase(
        anterior.tipo === "marcado" ? { ...anterior, podeDesfazer: false } : { tipo: "pronto" },
      );
      setErro("Não conseguimos desfazer. Abra a sessão e use Corrigir presença.");
      return;
    }
    setFase({ tipo: "pronto" });
    setAnuncio(`Desfeito. ${sessao.patient_name} volta para Agendada.`);
    onAlterada?.("agendada");
  };

  const botao =
    "inline-flex min-h-11 flex-1 items-center justify-center rounded-lg px-3 text-base font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 disabled:opacity-60";

  return (
    <div className="flex flex-col gap-2">
      <span className="sr-only" aria-live="polite" role="status">
        {anuncio}
      </span>

      {fase.tipo === "pronto" && (
        <div className="flex gap-2">
          <button
            type="button"
            className={`${botao} bg-indigo-600 text-white hover:bg-indigo-700`}
            aria-label={nomeAcessivelVeio(sessao.patient_name, sessao.start_time)}
            onClick={() => void marcar("veio")}
          >
            Veio
          </button>
          <button
            type="button"
            className={`${botao} bg-white text-gray-900 hover:bg-gray-50`}
            style={{ border: "1px solid #8A9199" }}
            aria-label={nomeAcessivelFaltou(sessao.patient_name, sessao.start_time)}
            onClick={() => setFase({ tipo: "perguntando" })}
          >
            Faltou
          </button>
        </div>
      )}

      {fase.tipo === "perguntando" && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-base font-medium text-gray-900">
            A família avisou antes?
          </legend>
          <div className="flex gap-2">
            <button
              type="button"
              className={`${botao} bg-white text-gray-900`}
              style={{ border: "1px solid #8A9199" }}
              onClick={() => setFase({ tipo: "motivo" })}
            >
              Sim, avisou
            </button>
            <button
              type="button"
              className={`${botao} bg-white text-gray-900`}
              style={{ border: "1px solid #8A9199" }}
              onClick={() => void marcar("faltou_sem_aviso")}
            >
              Não avisou
            </button>
          </div>
          <button
            type="button"
            className="min-h-11 text-base font-medium text-indigo-700 underline"
            onClick={() => setFase({ tipo: "pronto" })}
          >
            Voltar
          </button>
        </fieldset>
      )}

      {fase.tipo === "motivo" && (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-base font-medium text-gray-900">Qual foi o motivo?</legend>
          <div className="grid grid-cols-2 gap-2">
            {MOTIVOS_FALTA_AVISADA.map((m) => (
              <button
                key={m.codigo}
                type="button"
                className={`${botao} bg-white text-gray-900`}
                style={{ border: "1px solid #8A9199" }}
                onClick={() => void marcar("faltou_avisou", m.codigo)}
              >
                {m.rotulo}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="min-h-11 text-base font-medium text-indigo-700 underline"
            onClick={() => setFase({ tipo: "perguntando" })}
          >
            Voltar
          </button>
        </fieldset>
      )}

      {fase.tipo === "salvando" && (
        <p className="min-h-11 text-base text-gray-700" aria-busy="true">
          {fase.marca === "desfazer" ? "Desfazendo..." : "Salvando..."}
        </p>
      )}

      {fase.tipo === "marcado" && (
        <div className="flex min-h-11 items-center gap-3">
          <span
            className="inline-flex items-center rounded-full px-3 py-1 text-sm font-semibold"
            style={
              fase.marca === "veio"
                ? { background: "#DCFCE7", color: "#15803D" }
                : { background: "#FFFBEB", color: "#B45309" }
            }
          >
            {STATUS_CLINICA[statusDaMarca(fase.marca)]}
          </span>
          {fase.podeDesfazer && (
            <button
              type="button"
              onClick={() => void desfazer()}
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg px-3 text-base font-semibold text-indigo-700 underline hover:bg-indigo-50"
              aria-label={`Desfazer: ${sessao.patient_name}, sessão das ${sessao.start_time.slice(0, 5)}`}
            >
              Desfazer
            </button>
          )}
        </div>
      )}

      {erro && (
        <p role="alert" className="text-sm font-medium" style={{ color: "#B91C1C" }}>
          {erro}
        </p>
      )}
    </div>
  );
}
