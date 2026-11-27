import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo } from "react";
import { AlertCircle, ChevronRight } from "lucide-react";
import { authHeaders } from "@/lib/auth-headers";
import { addDaysISO } from "@/lib/date";
import { listQueueEntriesServer } from "@/lib/queue.functions";
import { listClinicReplacementsServer } from "@/lib/clinic-agenda.functions";
import { getAuthorizationAlertsServer } from "@/lib/clinic-financial.functions";
import { Skeleton } from "@/components/ui/skeleton";
import { useClinicaAtual } from "@/components/clinica/fatia1/useClinicaAtual";
import {
  useMembros,
  useSalas,
  useSessoesIntervalo,
} from "@/components/clinica/fatia1/dadosDaClinica";
import { LinhaSessao } from "@/components/clinica/fatia1/LinhaSessao";
import { useAlterarStatus } from "@/components/clinica/fatia1/PresencaAcoes";
import { ErroDeCarga } from "@/components/clinica/fatia1/SemPermissao";
import {
  agoraHHMM,
  contarHoje,
  hojeISO,
  nomeDaContagem,
  sessoesDoDia,
  tituloDoHoje,
} from "@/components/clinica/fatia1/hoje";
import { pode } from "@/components/clinica/fatia1/papeis";

export const Route = createFileRoute("/_auth/clinica/")({
  head: () => ({
    meta: [{ title: "Hoje — Clínica TEAmo" }],
  }),
  component: ClinicaHoje,
});

// "Hoje" por papel (doc 52, T1):
// - Recepção e Coordenação: contagens + "Agenda de hoje" de toda a clínica;
// - Coordenação: mais o bloco "Requer atenção" (convênio);
// - Terapeuta e AT: "Minha agenda de hoje", só com as próprias sessões.
/** Unidade dita pelo leitor de tela depois do número ("3 sessões", "1 pessoa"). */
function unidadeDoCartao(rotulo: string, n: number): string {
  const [um, varios] =
    rotulo === "Novos na fila"
      ? ["pessoa", "pessoas"]
      : rotulo.startsWith("Reposi")
        ? ["reposição", "reposições"]
        : ["sessão", "sessões"];
  return n === 1 ? um : varios;
}

function ClinicaHoje() {
  const { clinica, clinicId, papel, userId } = useClinicaAtual();
  const queryClient = useQueryClient();
  const alterarStatus = useAlterarStatus();
  const hoje = hojeISO();
  const agora = agoraHHMM();
  const veTudo = pode.verAgendaToda(papel);
  const ehCoordenacao = pode.verRequerAtencao(papel);

  // Últimos 7 dias + hoje: presença atrasada também entra na contagem (T9).
  const inicio = addDaysISO(hoje, -7);
  const sessoesQuery = useSessoesIntervalo(clinicId, inicio, 8, {
    therapistId: veTudo ? null : userId,
    habilitado: !!papel,
  });
  const membrosQuery = useMembros(clinicId);
  const salasQuery = useSalas(clinicId);

  const listQueue = useServerFn(listQueueEntriesServer);
  const listReplacements = useServerFn(listClinicReplacementsServer);
  const getAlerts = useServerFn(getAuthorizationAlertsServer);

  const filaQuery = useQuery({
    queryKey: ["hojeFila", clinicId],
    enabled: !!clinicId && pode.verFila(papel),
    staleTime: 60_000,
    queryFn: async () =>
      listQueue({ data: { clinicId, status: "aguardando" }, headers: await authHeaders() }),
  });

  const reposicoesQuery = useQuery({
    queryKey: ["hojeReposicoes", clinicId],
    enabled: !!clinicId && veTudo,
    staleTime: 60_000,
    queryFn: async () =>
      listReplacements({ data: { clinicId, status: "pendente" }, headers: await authHeaders() }),
  });

  // encaixe D: quando <AlertasConvenioBlock/> chegar (parte D), ele substitui
  // esta leitura e o bloco "Requer atenção" abaixo.
  const alertasQuery = useQuery({
    queryKey: ["authorizationAlerts", clinicId],
    enabled: !!clinicId && ehCoordenacao,
    staleTime: 60_000,
    queryFn: async () => getAlerts({ data: { clinicId }, headers: await authHeaders() }),
  });

  const sessoes = sessoesQuery.data ?? [];
  const minhas = veTudo ? sessoes : sessoes.filter((s) => s.therapist_user_id === userId);
  const deHoje = sessoesDoDia(minhas, hoje);
  const contagens = contarHoje(minhas, hoje, agora);

  const nomes = useMemo(
    () => new Map((membrosQuery.data ?? []).map((m) => [m.userId, m.nome])),
    [membrosQuery.data],
  );
  const salas = useMemo(
    () => new Map((salasQuery.data ?? []).map((s) => [s.id, s.name])),
    [salasQuery.data],
  );
  const nomeDaSala = (id: string | null) => (id ? (salas.get(id) ?? null) : null);

  const atualizar = () => void queryClient.invalidateQueries({ queryKey: ["clinicSessions"] });

  if (!clinica) return null;

  const cartoes: {
    rotulo: string;
    n: number | null;
    to: string;
    search?: Record<string, string>;
  }[] = veTudo
    ? [
        {
          rotulo: "Sem confirmação",
          n: contagens.semConfirmacao,
          to: "/clinica/agenda",
          search: { filtro: "sem_confirmacao" },
        },
        {
          rotulo: "Presença a marcar",
          n: contagens.presencaAMarcar,
          to: "/clinica/agenda",
          search: { filtro: "presenca" },
        },
        {
          rotulo: "Reposições em aberto",
          n: reposicoesQuery.data?.ok ? reposicoesQuery.data.replacements.length : null,
          to: "/clinica/agenda/reposicoes",
        },
        {
          rotulo: "Novos na fila",
          n: Array.isArray(filaQuery.data) ? filaQuery.data.length : null,
          to: "/clinica/pacientes",
          search: { aba: "fila" },
        },
      ]
    : [
        {
          rotulo: "Presença a marcar",
          n: contagens.presencaAMarcar,
          to: "/clinica/agenda",
          search: { filtro: "presenca" },
        },
      ];

  const alertas = alertasQuery.data?.ok
    ? alertasQuery.data.alerts.filter((a) => a.daysUntilExpiry <= 30 || a.sessionsRemaining <= 3)
    : [];

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-5 px-4 py-5 md:px-6">
      <header>
        <h1 className="text-2xl font-bold text-gray-900">{tituloDoHoje(hoje)}</h1>
        <p className="mt-0.5 text-base" style={{ color: "#5C636A" }}>
          {clinica.name}
        </p>
      </header>

      {/* Contagens: cada cartão abre a agenda filtrada */}
      <section aria-label="Resumo do dia">
        <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {cartoes.map((c) => (
            <li key={c.rotulo}>
              <Link
                to={c.to as "/clinica/agenda"}
                search={c.search as never}
                className="flex min-h-[88px] flex-col justify-between gap-1 rounded-xl bg-white p-4 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
                style={{ border: "0.5px solid #E5E7EB" }}
              >
                <span className="text-sm font-semibold text-gray-700">{c.rotulo}</span>
                <span className="text-3xl font-bold text-gray-900">
                  <span className="sr-only">: </span>
                  {c.n === null ? "-" : c.n}
                  <span className="sr-only">
                    {" "}
                    {c.n === null ? "não carregou" : unidadeDoCartao(c.rotulo, c.n)}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* Requer atenção (coordenação) */}
      {ehCoordenacao && (
        <section
          aria-labelledby="requer-atencao"
          className="flex flex-col gap-3 rounded-xl bg-white p-4"
          style={{ border: "0.5px solid #E5E7EB" }}
        >
          <h2 id="requer-atencao" className="text-lg font-semibold text-gray-900">
            Requer atenção
          </h2>
          {/* encaixe D: <AlertasConvenioBlock clinicId={clinicId} /> */}
          <ul className="flex flex-col gap-2">
            {contagens.aguardandoPlano > 0 && (
              <li
                className="flex min-h-11 items-center gap-3 rounded-lg px-3 py-2"
                style={{ background: "#FFFBEB" }}
              >
                <AlertCircle size={18} color="#B45309" aria-hidden="true" />
                <Link
                  to="/clinica/agenda"
                  search={{ filtro: "aguardando_plano" } as never}
                  className="flex-1 text-base font-medium"
                  style={{ color: "#B45309" }}
                >
                  {nomeDaContagem("Aguardando liberação do plano", contagens.aguardandoPlano)}
                </Link>
              </li>
            )}
            {alertas.slice(0, 5).map((a) => (
              <li
                key={a.authorizationId}
                className="flex min-h-11 items-center gap-3 rounded-lg px-3 py-2"
                style={{ background: "#FFFBEB" }}
              >
                <AlertCircle size={18} color="#B45309" aria-hidden="true" />
                <p className="flex-1 text-base" style={{ color: "#92400E" }}>
                  {a.patientName}: liberação do plano{" "}
                  {a.daysUntilExpiry < 0
                    ? "vencida"
                    : `vence em ${a.daysUntilExpiry} ${a.daysUntilExpiry === 1 ? "dia" : "dias"}`}
                  {a.sessionsRemaining <= 3 ? `, restam ${a.sessionsRemaining} sessões` : ""}
                </p>
                <Link
                  to="/clinica/financeiro"
                  className="inline-flex min-h-11 items-center gap-1 text-base font-semibold text-indigo-700"
                >
                  Ver <ChevronRight size={16} aria-hidden="true" />
                </Link>
              </li>
            ))}
            {contagens.aguardandoPlano === 0 && alertas.length === 0 && !alertasQuery.isLoading && (
              <li className="text-base text-gray-700">Nada pede atenção agora.</li>
            )}
          </ul>
        </section>
      )}

      {/* Agenda de hoje */}
      <section
        aria-labelledby="agenda-hoje"
        className="flex flex-col gap-2 rounded-xl bg-white p-4"
        style={{ border: "0.5px solid #E5E7EB" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="agenda-hoje" className="text-lg font-semibold text-gray-900">
            {veTudo ? "Agenda de hoje" : "Minha agenda de hoje"}
          </h2>
          <Link
            to="/clinica/agenda"
            className="inline-flex min-h-11 items-center gap-1 text-base font-semibold text-indigo-700"
          >
            Ver agenda <ChevronRight size={16} aria-hidden="true" />
          </Link>
        </div>

        {sessoesQuery.isLoading ? (
          <div aria-busy="true" className="flex flex-col gap-3 py-2">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : sessoesQuery.isError ? (
          <ErroDeCarga oque="a agenda de hoje" onTentar={() => void sessoesQuery.refetch()} />
        ) : deHoje.length === 0 ? (
          <p className="py-4 text-base text-gray-700">
            {veTudo
              ? "Nenhuma sessão hoje. Para marcar, use Agenda > Novo agendamento."
              : "Você não tem sessões hoje."}
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-gray-100">
            {deHoje.map((s) => (
              <LinhaSessao
                key={s.id}
                sessao={s}
                hoje={hoje}
                nomeProfissional={veTudo ? (nomes.get(s.therapist_user_id) ?? null) : null}
                nomeDaSala={nomeDaSala}
                podePresenca={pode.marcarPresenca(papel, s.therapist_user_id === userId)}
                alterarStatus={alterarStatus}
                onAlterada={atualizar}
              />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
