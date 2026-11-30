import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { authHeaders } from "@/lib/auth-headers";
import { markAttendanceServer } from "@/lib/clinic-agenda-f1.functions";
import {
  decideSessionCoverageServer,
  getAuthorizationBalancesServer,
  linkSessionAuthorizationServer,
} from "@/lib/clinic-insurance.functions";
import type { AttendanceInput, ClinicSessionView, Result } from "@/types/fatia1";
import type { AuthorizationBalance } from "@/types/clinic-financial";
import { AvisoCobertura } from "@/components/clinica/convenio/AvisoCobertura";
import { horaCurta } from "./agendamento";
import { STATUS_CLINICA, type StatusSessao } from "./glossario";
import type { PapelClinica } from "./papeis";
import {
  avisoAntesDoVeio,
  avisoDaMarca,
  decisaoDaEscolha,
  DESFAZER_MS,
  entradaDaMarca,
  entradaDoDesfazer,
  ERRO_DESFAZER,
  MOTIVOS_FALTA_AVISADA,
  nomeAcessivelFaltou,
  nomeAcessivelVeio,
  statusDaMarca,
  sessaoJaComecou,
  textoDoErroDePresenca,
  dadosDaDecisao,
  type EscolhaDeCobertura,
  type MarcaPresenca,
  type MotivoFalta,
} from "./presenca";

export type SessaoParaPresenca = {
  id: string;
  clinic_id: string;
  patient_id: string | null;
  patient_name: string;
  session_date: string;
  start_time: string;
  status: string;
  specialty: string | null;
  coverage_status: string;
  insurance_authorization_id: string | null;
};

type Fase =
  | { tipo: "pronto" }
  | { tipo: "cobertura" }
  | { tipo: "perguntando" }
  | { tipo: "motivo" }
  | { tipo: "salvando"; marca: MarcaPresenca | "desfazer" }
  | { tipo: "marcado"; marca: MarcaPresenca; podeDesfazer: boolean };

/** Grava presença/falta (markAttendanceServer, parte A). Devolve o Result do servidor. */
export type AlterarStatus = (input: AttendanceInput) => Promise<Result<ClinicSessionView>>;

export function useAlterarStatus(): AlterarStatus {
  const mark = useServerFn(markAttendanceServer);
  return async (input) => mark({ data: input, headers: await authHeaders() });
}

/** Chave do saldo por paciente (getAuthorizationBalancesServer, parte D). */
export const chaveDoSaldo = (clinicId: string, patientId?: string | null) =>
  patientId
    ? (["clinic-insurance-balance", clinicId, patientId] as const)
    : (["clinic-insurance-balance", clinicId] as const);

/** Saldo e alertas do plano mudam na hora (view de D): recarrega os dois. */
export function invalidarPlano(qc: ReturnType<typeof useQueryClient>, clinicId: string) {
  void qc.invalidateQueries({ queryKey: ["clinic-insurance-alerts", clinicId] });
  void qc.invalidateQueries({ queryKey: chaveDoSaldo(clinicId) });
}

const ehEquipeDeAgenda = (p: PapelClinica | null | undefined) =>
  p === "coordinator" || p === "receptionist";

/**
 * Presença em 1 toque e falta em 2, com "Desfazer" por 10 s (doc 52, T9).
 * Nunca mostra "Veio" sem ter salvo: a etiqueta só aparece depois da resposta
 * do servidor; se falhar, volta aos botões com a mensagem (nunca o erro cru).
 * Sessão acima do autorizado (a "9ª de 8") pede confirmação com <AvisoCobertura/>.
 */
export function PresencaAcoes({
  sessao,
  papel,
  alterarStatus,
  onAlterada,
  desfazerMs = DESFAZER_MS,
}: {
  sessao: SessaoParaPresenca;
  papel?: PapelClinica | null;
  alterarStatus: AlterarStatus;
  onAlterada?: (status: StatusSessao) => void;
  desfazerMs?: number;
}) {
  const qc = useQueryClient();
  const getSaldos = useServerFn(getAuthorizationBalancesServer);
  const decidir = useServerFn(decideSessionCoverageServer);
  const ligar = useServerFn(linkSessionAuthorizationServer);
  const [fase, setFase] = useState<Fase>({ tipo: "pronto" });
  const [anuncio, setAnuncio] = useState("");
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clinicId = sessao.clinic_id;
  // N-02: antes do horário, só a falta avisada (o servidor recusa o resto).
  const [comecou, setComecou] = useState(() => sessaoJaComecou(sessao));
  useEffect(() => {
    if (comecou) return;
    const id = setInterval(() => setComecou(sessaoJaComecou(sessao)), 30_000);
    return () => clearInterval(id);
  }, [comecou, sessao]);

  // Saldo da senha ligada à sessão: decide se o "Veio" pede confirmação (9ª de 8).
  const saldoQ = useQuery({
    queryKey: chaveDoSaldo(clinicId, sessao.patient_id),
    enabled:
      !!clinicId &&
      !!sessao.patient_id &&
      !!sessao.insurance_authorization_id &&
      sessao.status === "agendada",
    retry: false,
    staleTime: 30_000,
    queryFn: async (): Promise<AuthorizationBalance[]> => {
      const res = await getSaldos({
        data: { clinicId, patientId: sessao.patient_id ?? undefined },
        headers: await authHeaders(),
      });
      if (!res.ok) throw new Error(res.error);
      return res.balances;
    },
  });
  const avisoCobertura = avisoAntesDoVeio(sessao, saldoQ.data);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const iniciarJanela = (status: StatusSessao) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setFase((f) => (f.tipo === "marcado" ? { ...f, podeDesfazer: false } : f));
      onAlterada?.(status);
    }, desfazerMs);
  };

  /** Grava a decisão do plano em D (só coordenação e recepção podem). */
  const gravarDecisao = async (escolha: EscolhaDeCobertura): Promise<string | null> => {
    const d = decisaoDaEscolha(escolha);
    if (!d) return null;
    if (!ehEquipeDeAgenda(papel)) {
      return "A presença foi marcada. A decisão sobre o plano fica com a coordenação ou a recepção.";
    }
    try {
      const headers = await authHeaders();
      const res =
        d.tipo === "ligar"
          ? await ligar({
              data: { clinicId, sessionId: sessao.id, authorizationId: d.authorizationId },
              headers,
            })
          : await decidir({
              data: { clinicId, sessionIds: [sessao.id], ...dadosDaDecisao(d) },
              headers,
            });
      if (!res.ok)
        return `A presença foi marcada, mas a decisão sobre o plano não foi gravada: ${res.error}`;
      return null;
    } catch {
      return "A presença foi marcada, mas a decisão sobre o plano não foi gravada. Registre em Convênios.";
    }
  };

  const marcar = async (
    marca: MarcaPresenca,
    motivo?: MotivoFalta,
    escolha?: EscolhaDeCobertura,
  ) => {
    setErro("");
    setAviso("");
    setFase({ tipo: "salvando", marca });
    const entrada = entradaDaMarca(clinicId, sessao.id, marca, motivo);
    let res: Result<ClinicSessionView> | null;
    try {
      res = await alterarStatus(entrada);
    } catch {
      res = null;
    }
    if (!res || !res.ok) {
      const texto = textoDoErroDePresenca(res && !res.ok ? res : null);
      setFase({ tipo: "pronto" });
      setErro(texto);
      setAnuncio(texto);
      return;
    }
    invalidarPlano(qc, clinicId);
    if (escolha) {
      const problema = await gravarDecisao(escolha);
      if (problema) setAviso(problema);
      invalidarPlano(qc, clinicId);
    }
    setFase({ tipo: "marcado", marca, podeDesfazer: true });
    setAnuncio(`${avisoDaMarca(marca)} ${sessao.patient_name}: ${STATUS_CLINICA[entrada.status]}.`);
    iniciarJanela(entrada.status);
  };

  const desfazer = async () => {
    if (timer.current) clearTimeout(timer.current);
    const anterior = fase;
    setErro("");
    setFase({ tipo: "salvando", marca: "desfazer" });
    let res: Result<ClinicSessionView> | null;
    try {
      res = await alterarStatus(entradaDoDesfazer(clinicId, sessao.id));
    } catch {
      res = null;
    }
    if (!res || !res.ok) {
      setFase(anterior.tipo === "marcado" ? anterior : { tipo: "pronto" });
      setErro(textoDoErroDePresenca(res && !res.ok ? res : null, ERRO_DESFAZER));
      if (anterior.tipo === "marcado") iniciarJanela(statusDaMarca(anterior.marca));
      return;
    }
    // O saldo volta sozinho (a view de D só conta realizadas): basta recarregar.
    invalidarPlano(qc, clinicId);
    setFase({ tipo: "pronto" });
    setAviso("");
    setAnuncio(`Desfeito. ${sessao.patient_name} volta para Agendada.`);
    onAlterada?.("agendada");
  };

  const aoVeio = () => {
    if (avisoCobertura) {
      setErro("");
      setFase({ tipo: "cobertura" });
      return;
    }
    void marcar("veio");
  };

  const botao =
    "inline-flex min-h-11 flex-1 items-center justify-center rounded-lg px-3 text-base font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 disabled:opacity-60";

  return (
    <div className="flex flex-col gap-2">
      <span className="sr-only" aria-live="polite" role="status">
        {anuncio}
      </span>

      {fase.tipo === "pronto" && !comecou && (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-gray-700">
            A presença abre às {horaCurta(sessao.start_time)}, no horário da sessão.
          </p>
          <button
            type="button"
            className={`${botao} bg-white text-gray-900 hover:bg-gray-50`}
            style={{ border: "1px solid #8A9199" }}
            aria-label={`Registrar que a família de ${sessao.patient_name} avisou falta na sessão das ${horaCurta(sessao.start_time)}`}
            onClick={() => {
              setErro("");
              setFase({ tipo: "motivo" });
            }}
          >
            A família avisou falta
          </button>
        </div>
      )}

      {fase.tipo === "pronto" && comecou && (
        <div className="flex gap-2">
          <button
            type="button"
            className={`${botao} bg-indigo-600 text-white hover:bg-indigo-700`}
            aria-label={nomeAcessivelVeio(sessao.patient_name, sessao.start_time)}
            onClick={aoVeio}
          >
            Veio
          </button>
          <button
            type="button"
            className={`${botao} bg-white text-gray-900 hover:bg-gray-50`}
            style={{ border: "1px solid #8A9199" }}
            aria-label={nomeAcessivelFaltou(sessao.patient_name, sessao.start_time)}
            onClick={() => {
              setErro("");
              setFase({ tipo: "perguntando" });
            }}
          >
            Faltou
          </button>
        </div>
      )}

      {fase.tipo === "cobertura" && avisoCobertura && (
        <AvisoCobertura
          warning={avisoCobertura}
          onConfirm={(escolha) => void marcar("veio", undefined, escolha)}
          onCancel={() => setFase({ tipo: "pronto" })}
        />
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

      {aviso && (
        <p role="status" className="text-sm font-medium" style={{ color: "#B45309" }}>
          {aviso}
        </p>
      )}

      {erro && (
        <p role="alert" className="text-sm font-medium" style={{ color: "#B91C1C" }}>
          {erro}
        </p>
      )}
    </div>
  );
}
