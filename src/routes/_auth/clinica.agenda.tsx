import {
  createFileRoute,
  Link,
  Outlet,
  useChildMatches,
  useNavigate,
} from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  Plus,
  RotateCcw,
  UserMinus,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { useIsMobile } from "@/hooks/use-mobile";
import { authHeaders } from "@/lib/auth-headers";
import { addDaysISO } from "@/lib/date";
import { useClinicPlan } from "@/services/subscription.service";
import { useUpgrade } from "@/components/premium/PremiumGate";
import { registerTherapistAbsenceServer } from "@/lib/clinic-agenda.functions";
import { cancelSessionServer } from "@/lib/clinic-agenda-f1.functions";
import type { AbsenceReason } from "@/types/fatia1";
import type { AbsenceType } from "@/types/clinic-agenda";
import { ABSENCE_TYPE_LABELS } from "@/types/clinic-agenda";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useClinicaAtual } from "@/components/clinica/fatia1/useClinicaAtual";
import {
  nomeDoProfissional as nomeDoProfissionalDaSessao,
  useMembros,
  useSalas,
  useSessoesIntervalo,
  type Membro,
  type SessaoClinica,
} from "@/components/clinica/fatia1/dadosDaClinica";
import {
  EtiquetaSessao,
  etiquetasDaSessao,
  localDaSessao,
  StatusDaSessao,
} from "@/components/clinica/fatia1/LinhaSessao";
import { PresencaAcoes, useAlterarStatus } from "@/components/clinica/fatia1/PresencaAcoes";
import { ErroDeCarga } from "@/components/clinica/fatia1/SemPermissao";
import { NovoAgendamento } from "@/components/clinica/fatia1/NovoAgendamento";
import { agoraHHMM, hojeISO } from "@/components/clinica/fatia1/hoje";
import { mostraBotoesDePresenca } from "@/components/clinica/fatia1/presenca";
import { pode } from "@/components/clinica/fatia1/papeis";
import { dataCurta, diaDaSemanaISO, diaEData } from "@/components/clinica/fatia1/agendamento";
import {
  DIAS_SEMANA_TITULO,
  ESPECIALIDADE_ROTULO,
  TIPO_SESSAO_ROTULO,
  type Especialidade,
  type TipoSessao,
} from "@/components/clinica/fatia1/glossario";
import {
  cabecalhoDoPainel,
  colunasDaAgenda,
  linhaDaSala,
  rotuloDoStatus,
  diasDaSemana,
  FILTRO_ROTULO,
  FILTROS_AGENDA,
  filtrarSessoesDaAgenda,
  segundaDaSemana,
  type FiltroAgenda,
} from "@/components/clinica/fatia1/agendaVisao";
import { PAPEIS_QUE_ATENDEM } from "@/components/clinica/fatia1/novoAgendamentoRegras";

const buscaDaAgenda = z.object({
  filtro: z.enum(FILTROS_AGENDA).optional().catch(undefined),
  /** Abre "Novo agendamento" já com a criança escolhida (vem do cadastro ou da ficha, T3/T4). */
  paciente: z.string().uuid().optional().catch(undefined),
});

export const Route = createFileRoute("/_auth/clinica/agenda")({
  head: () => ({ meta: [{ title: "Agenda — Clínica TEAmo" }] }),
  validateSearch: (s: Record<string, unknown>) => buscaDaAgenda.parse(s),
  component: ClinicAgendaRoute,
});

type VerPor = "profissional" | "sala";

const BORDA_CAMPO = "#8A9199";
const BOTAO_CONTORNO =
  "inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg bg-white px-4 text-base font-medium text-gray-900 hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2";

/** /clinica/agenda/reposicoes é rota filha: quando ativa, mostra só ela. */
function ClinicAgendaRoute() {
  const filhas = useChildMatches();
  if (filhas.length > 0) return <Outlet />;
  return <ClinicAgendaPage />;
}

export default function ClinicAgendaPage() {
  const { clinicId, papel, userId, carregando: carregandoClinica } = useClinicaAtual();
  const { filtro, paciente } = Route.useSearch();
  const navigate = useNavigate({ from: "/clinica/agenda" });
  const queryClient = useQueryClient();
  const { openUpgrade } = useUpgrade();
  const isMobile = useIsMobile();
  const { isClinicPremium } = useClinicPlan(clinicId || undefined);

  const hoje = hojeISO();
  const agora = agoraHHMM();
  const [segunda, setSegunda] = useState(() => segundaDaSemana(hoje));
  const [verPor, setVerPor] = useState<VerPor>("profissional");
  const [diaEscolhido, setDiaEscolhido] = useState<string | null>(null);
  const [sessaoAberta, setSessaoAberta] = useState<SessaoClinica | null>(null);
  const [ausenciaAberta, setAusenciaAberta] = useState(false);
  const [novoAberto, setNovoAberto] = useState(() => !!paciente);

  const veTudo = pode.verAgendaToda(papel);
  const podeAgendar = pode.agendar(papel);

  // Terapeuta e AT veem só a própria agenda (T7): o filtro vai para o servidor.
  const sessoesQ = useSessoesIntervalo(clinicId, segunda, 7, {
    therapistId: veTudo ? null : userId,
    habilitado: !!papel && (veTudo || !!userId),
  });
  // A equipe só é listada para coordenação e recepção; os outros usam o nome que vem na sessão.
  const membrosQ = useMembros(clinicId, { habilitado: veTudo });
  const salasQ = useSalas(clinicId);

  const nomesDaEquipe = useMemo(
    () => new Map((membrosQ.data ?? []).map((m) => [m.userId, m.nome])),
    [membrosQ.data],
  );
  const nomeDoProfissional = (s: SessaoClinica): string | null =>
    nomeDoProfissionalDaSessao(s, nomesDaEquipe);
  const nomeDaSala = (id: string | null): string | null =>
    id ? (salasQ.data?.find((s) => s.id === id)?.name ?? null) : null;

  const todas = useMemo(() => sessoesQ.data ?? [], [sessoesQ.data]);
  const visiveis = useMemo(
    () =>
      filtrarSessoesDaAgenda(
        veTudo ? todas : todas.filter((s) => s.therapist_user_id === userId),
        filtro,
        hoje,
        agora,
      ),
    [todas, filtro, hoje, agora, veTudo, userId],
  );
  const temDomingo = visiveis.some((s) => diaDaSemanaISO(s.session_date) === 0);
  const dias = diasDaSemana(segunda, temDomingo);
  const porDia = useMemo(() => {
    const m = new Map<string, SessaoClinica[]>();
    for (const d of dias) m.set(d, []);
    for (const s of visiveis) m.get(s.session_date)?.push(s);
    for (const lista of m.values()) lista.sort((a, b) => a.start_time.localeCompare(b.start_time));
    return m;
  }, [visiveis, dias]);

  const diaAtivo =
    diaEscolhido && dias.includes(diaEscolhido)
      ? diaEscolhido
      : dias.includes(hoje)
        ? hoje
        : dias[0];

  useEffect(() => {
    // Ao mudar de semana, volta para o dia padrão (hoje ou segunda).
    setDiaEscolhido(null);
  }, [segunda]);

  // Mantém o painel com os dados mais novos depois de marcar presença.
  useEffect(() => {
    if (!sessaoAberta) return;
    const nova = todas.find((s) => s.id === sessaoAberta.id);
    if (nova && nova !== sessaoAberta) setSessaoAberta(nova);
  }, [todas, sessaoAberta]);

  const fimDaSemana = dias[dias.length - 1];
  const rotuloSemana = `${dataCurta(segunda)} a ${dataCurta(fimDaSemana)}`;

  const tirarFiltro = () => void navigate({ search: {} });
  const usarFiltro = (f: FiltroAgenda | undefined) =>
    void navigate({ search: f ? { filtro: f } : {} });

  const profissionaisDaClinica = (membrosQ.data ?? []).filter((m) =>
    (PAPEIS_QUE_ATENDEM as readonly string[]).includes(m.papel),
  );

  const bloco = (s: SessaoClinica, compacto = false) => (
    <BlocoSessao
      key={s.id}
      sessao={s}
      hoje={hoje}
      profissional={nomeDoProfissional(s)}
      local={localDaSessao(s, nomeDaSala)}
      compacto={compacto}
      onAbrir={() => setSessaoAberta(s)}
    />
  );

  const carregando = carregandoClinica || sessoesQ.isLoading;

  return (
    <div className="mx-auto flex w-full max-w-[1400px] flex-col gap-4 px-4 py-6 sm:px-6">
      {/* Cabeçalho: compacto e sem estouro em 390 px (REVISAO-DESIGN item 3) */}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3">
          <h1 className="text-2xl font-bold text-gray-900">Agenda</h1>
          {!veTudo && papel && <p className="text-base text-[#5C636A]">Só as suas sessões</p>}
        </div>
        {podeAgendar && (
          <div className="flex w-full items-center gap-2 sm:w-auto">
            <button
              type="button"
              onClick={() => setNovoAberto(true)}
              className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-4 text-base font-semibold text-white hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 sm:flex-none"
            >
              <Plus size={18} aria-hidden="true" />
              Novo agendamento
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Mais ações"
                  title="Mais ações"
                  className={`${BOTAO_CONTORNO} h-11 w-11 shrink-0 px-0 sm:w-auto sm:px-4`}
                  style={{ border: `1px solid ${BORDA_CAMPO}` }}
                >
                  <MoreHorizontal size={18} aria-hidden="true" />
                  <span className="hidden sm:inline">Mais ações</span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  className="min-h-11 gap-2 text-base"
                  onSelect={() =>
                    isClinicPremium ? setAusenciaAberta(true) : openUpgrade("clinica-sessoes")
                  }
                >
                  <UserMinus size={18} aria-hidden="true" />
                  Registrar ausência
                </DropdownMenuItem>
                <DropdownMenuItem asChild className="min-h-11 gap-2 text-base">
                  <Link to="/clinica/agenda/reposicoes">
                    <RotateCcw size={18} aria-hidden="true" />
                    Reposições
                  </Link>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>

      {/* Controles */}
      <div
        className="flex flex-col gap-3 rounded-xl bg-white px-3 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:px-4"
        style={{ border: "0.5px solid #E5E7EB" }}
      >
        <div className="flex min-w-0 items-center gap-1 sm:gap-2">
          <button
            aria-label="Semana anterior"
            title="Semana anterior"
            type="button"
            onClick={() => setSegunda((w) => addDaysISO(w, -7))}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
          >
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          <span
            className="min-w-0 flex-1 text-center text-base font-medium text-gray-900 sm:flex-none"
            aria-live="polite"
          >
            <span className="sr-only sm:not-sr-only">Semana de </span>
            {rotuloSemana}
          </span>
          <button
            aria-label="Próxima semana"
            title="Próxima semana"
            type="button"
            onClick={() => setSegunda((w) => addDaysISO(w, 7))}
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
          >
            <ChevronRight size={20} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => {
              setSegunda(segundaDaSemana(hoje));
              setDiaEscolhido(hoje);
            }}
            className={BOTAO_CONTORNO}
            style={{ border: `1px solid ${BORDA_CAMPO}` }}
          >
            Hoje
          </button>
        </div>

        {veTudo && !isMobile && (
          <div
            className="flex min-w-0 max-w-full items-center gap-2 overflow-x-auto"
            role="group"
            aria-labelledby="ver-por-rotulo"
          >
            <span id="ver-por-rotulo" className="sr-only">
              Ver a agenda
            </span>
            {(["profissional", "sala"] as VerPor[]).map((modo) => (
              <button
                key={modo}
                type="button"
                aria-pressed={verPor === modo}
                onClick={() => setVerPor(modo)}
                className={[
                  "inline-flex min-h-11 shrink-0 items-center whitespace-nowrap rounded-lg px-4 text-base font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600",
                  verPor === modo
                    ? "bg-indigo-600 text-white"
                    : "bg-white text-gray-900 hover:bg-gray-50",
                ].join(" ")}
                style={verPor === modo ? undefined : { border: `1px solid ${BORDA_CAMPO}` }}
              >
                {modo === "profissional" ? "Por profissional" : "Por sala"}
              </button>
            ))}
          </div>
        )}

        {veTudo && (
          <button
            type="button"
            aria-pressed={filtro === "aguardando_plano"}
            onClick={() =>
              usarFiltro(filtro === "aguardando_plano" ? undefined : "aguardando_plano")
            }
            className={[
              "inline-flex min-h-11 w-full items-center rounded-lg px-4 text-left text-base font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 sm:w-auto",
              filtro === "aguardando_plano"
                ? "bg-amber-50 text-[#B45309]"
                : "bg-white text-gray-900 hover:bg-gray-50",
            ].join(" ")}
            style={{
              border: `1px solid ${filtro === "aguardando_plano" ? "#B45309" : BORDA_CAMPO}`,
            }}
          >
            Só aguardando liberação do plano
          </button>
        )}
      </div>

      {filtro && (
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex min-h-11 max-w-full items-center gap-1 rounded-full bg-indigo-50 pl-4 pr-1 text-base font-medium text-indigo-800"
            style={{ border: "1px solid #C7D2FE" }}
          >
            Filtro: {FILTRO_ROTULO[filtro]}
            <button
              type="button"
              onClick={tirarFiltro}
              aria-label={`Tirar o filtro ${FILTRO_ROTULO[filtro]}`}
              title={`Tirar o filtro ${FILTRO_ROTULO[filtro]}`}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-indigo-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </span>
        </div>
      )}

      {/* Conteúdo */}
      {sessoesQ.isError ? (
        <ErroDeCarga oque="a agenda" onTentar={() => void sessoesQ.refetch()} />
      ) : carregando ? (
        <div aria-busy="true" className="flex flex-col gap-2">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-20 w-full rounded-lg" />
          ))}
        </div>
      ) : visiveis.length === 0 ? (
        <div
          className="flex flex-col items-center gap-3 rounded-xl bg-white px-6 py-10 text-center"
          style={{ border: "0.5px solid #E5E7EB" }}
        >
          <p className="text-base text-gray-900">
            {filtro
              ? "Nenhuma sessão com este filtro nesta semana."
              : "Nenhuma sessão nesta semana."}
          </p>
          {filtro ? (
            <button
              type="button"
              onClick={tirarFiltro}
              className={BOTAO_CONTORNO}
              style={{ border: `1px solid ${BORDA_CAMPO}` }}
            >
              Tirar o filtro
            </button>
          ) : (
            podeAgendar && (
              <button
                type="button"
                onClick={() => setNovoAberto(true)}
                className="inline-flex min-h-11 items-center rounded-lg bg-indigo-600 px-4 text-base font-semibold text-white hover:bg-indigo-700"
              >
                Novo agendamento
              </button>
            )
          )}
        </div>
      ) : isMobile || !veTudo ? (
        isMobile ? (
          <ListaPorDia
            dias={dias}
            diaAtivo={diaAtivo}
            hoje={hoje}
            porDia={porDia}
            onDia={setDiaEscolhido}
            bloco={bloco}
          />
        ) : (
          <GradeSemana dias={dias} hoje={hoje} porDia={porDia} bloco={bloco} />
        )
      ) : (
        <GradePorColuna
          dias={dias}
          diaAtivo={diaAtivo}
          hoje={hoje}
          porDia={porDia}
          onDia={setDiaEscolhido}
          verPor={verPor}
          profissionais={profissionaisDaClinica}
          salas={salasQ.data ?? []}
          bloco={bloco}
        />
      )}

      {sessaoAberta && (
        <PainelSessao
          sessao={sessaoAberta}
          hoje={hoje}
          ehDaPessoa={sessaoAberta.therapist_user_id === userId}
          clinicId={clinicId}
          papel={papel}
          profissional={nomeDoProfissional(sessaoAberta)}
          lado={isMobile ? "bottom" : "right"}
          onFechar={() => setSessaoAberta(null)}
          onAlterada={() => void queryClient.invalidateQueries({ queryKey: ["clinicSessions"] })}
        />
      )}

      {podeAgendar && (
        <NovoAgendamento
          clinicId={clinicId}
          papel={papel}
          open={novoAberto}
          onOpenChange={(aberto) => {
            setNovoAberto(aberto);
            if (!aberto && paciente) void navigate({ search: filtro ? { filtro } : {} });
          }}
          patientIdInicial={paciente}
        />
      )}

      {ausenciaAberta && (
        <AbsenceModal
          clinicId={clinicId}
          profissionais={profissionaisDaClinica}
          carregandoProfissionais={membrosQ.isLoading}
          onClose={() => setAusenciaAberta(false)}
          onSuccess={() => {
            void queryClient.invalidateQueries({ queryKey: ["clinicSessions"] });
            toast.success("Ausência registrada. Sessões canceladas e reposições criadas.");
            setAusenciaAberta(false);
            void navigate({ to: "/clinica/agenda/reposicoes" });
          }}
        />
      )}
    </div>
  );
}

// ─── Bloco da sessão (hora, criança, especialidade, profissional, local, etiquetas) ─

function BlocoSessao({
  sessao,
  hoje,
  profissional,
  local,
  compacto,
  onAbrir,
}: {
  sessao: SessaoClinica;
  hoje: string;
  profissional: string | null;
  local: string;
  compacto: boolean;
  onAbrir: () => void;
}) {
  const esp = sessao.specialty
    ? (ESPECIALIDADE_ROTULO[sessao.specialty as Especialidade] ?? null)
    : null;
  const etiquetas = etiquetasDaSessao(sessao, hoje);
  const cancelada =
    sessao.status === "cancelada_clinica" || sessao.status === "cancelada_terapeuta";
  const reposicao = sessao.session_type === "reposicao";
  return (
    <button
      type="button"
      onClick={onAbrir}
      className="flex w-full min-w-0 flex-col gap-1 rounded-lg px-3 py-2.5 text-left hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
      style={{
        background: cancelada ? "#F8F9FA" : "#EEF2FF",
        border: reposicao
          ? "1.5px dashed #4F46E5"
          : `1px solid ${cancelada ? "#CED4DA" : "#A5B4FC"}`,
      }}
    >
      <span
        className={`break-words text-base font-semibold ${cancelada ? "text-gray-700 line-through" : "text-gray-900"}`}
      >
        {sessao.patient_name}
      </span>
      {/* Status em texto (REVISAO-DESIGN item 4): "08:00 · 50 min · Agendada". */}
      <StatusDaSessao sessao={sessao} className="text-sm font-medium text-gray-900" />
      <span className="break-words text-sm text-gray-700">
        {[esp, compacto ? null : profissional, local].filter(Boolean).join(" · ")}
      </span>
      {compacto && profissional && (
        <span className="break-words text-sm text-gray-700">{profissional}</span>
      )}
      {etiquetas.length > 0 && (
        <span className="mt-0.5 flex flex-wrap gap-1">
          {etiquetas.map((e) => (
            <EtiquetaSessao key={e.texto} e={e} />
          ))}
        </span>
      )}
      <span className="sr-only">. Abrir a sessão</span>
    </button>
  );
}

// ─── Seletor de dias ────────────────────────────────────────────────────────

function SeletorDeDias({
  dias,
  diaAtivo,
  hoje,
  porDia,
  onDia,
}: {
  dias: string[];
  diaAtivo: string;
  hoje: string;
  porDia: Map<string, SessaoClinica[]>;
  onDia: (d: string) => void;
}) {
  return (
    <div
      className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap"
      role="group"
      aria-label="Dia da semana"
    >
      {dias.map((d) => {
        const ativo = d === diaAtivo;
        const n = porDia.get(d)?.length ?? 0;
        return (
          <button
            key={d}
            type="button"
            aria-pressed={ativo}
            onClick={() => onDia(d)}
            className={[
              "inline-flex min-h-11 flex-col items-center justify-center rounded-lg px-3 py-1 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600",
              ativo ? "bg-indigo-600 text-white" : "bg-white text-gray-900 hover:bg-gray-50",
            ].join(" ")}
            style={
              ativo ? undefined : { border: `1px solid ${d === hoje ? "#4F46E5" : BORDA_CAMPO}` }
            }
          >
            {/* Nome acessível = texto visível (WCAG 2.5.3), com o "hoje" só para leitor de tela. */}
            <span>
              {DIAS_SEMANA_TITULO[diaDaSemanaISO(d)].slice(0, 3)} {dataCurta(d)}
              {d === hoje && <span className="sr-only">, hoje,</span>}
            </span>
            <span>{n === 1 ? "1 sessão" : `${n} sessões`}</span>
          </button>
        );
      })}
    </div>
  );
}

// ─── Celular: lista por dia (sem grade, sem rolagem horizontal) ─────────────

function ListaPorDia({
  dias,
  diaAtivo,
  hoje,
  porDia,
  onDia,
  bloco,
}: {
  dias: string[];
  diaAtivo: string;
  hoje: string;
  porDia: Map<string, SessaoClinica[]>;
  onDia: (d: string) => void;
  bloco: (s: SessaoClinica) => React.ReactNode;
}) {
  const lista = porDia.get(diaAtivo) ?? [];
  return (
    <div className="flex flex-col gap-3">
      <SeletorDeDias dias={dias} diaAtivo={diaAtivo} hoje={hoje} porDia={porDia} onDia={onDia} />
      <h2 className="text-lg font-bold text-gray-900">
        {DIAS_SEMANA_TITULO[diaDaSemanaISO(diaAtivo)]}, {dataCurta(diaAtivo)}
        {diaAtivo === hoje ? " (hoje)" : ""}
      </h2>
      {lista.length === 0 ? (
        <p className="text-base text-[#5C636A]">Nenhuma sessão neste dia.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {lista.map((s) => (
            <li key={s.id}>{bloco(s)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ─── Desktop, agenda de uma pessoa: semana em colunas por dia ───────────────

function GradeSemana({
  dias,
  hoje,
  porDia,
  bloco,
}: {
  dias: string[];
  hoje: string;
  porDia: Map<string, SessaoClinica[]>;
  bloco: (s: SessaoClinica) => React.ReactNode;
}) {
  return (
    <div className="overflow-x-auto rounded-xl bg-white" style={{ border: "0.5px solid #E5E7EB" }}>
      <div
        className="grid min-w-[900px]"
        style={{ gridTemplateColumns: `repeat(${dias.length}, minmax(0, 1fr))` }}
      >
        {dias.map((d, i) => (
          <section
            key={d}
            aria-label={`${DIAS_SEMANA_TITULO[diaDaSemanaISO(d)]}, ${dataCurta(d)}`}
            className={i > 0 ? "border-l border-gray-200" : ""}
          >
            <h2
              className={`border-b border-gray-200 px-3 py-2 text-center text-base font-semibold ${d === hoje ? "text-indigo-700" : "text-gray-900"}`}
            >
              {DIAS_SEMANA_TITULO[diaDaSemanaISO(d)]} {dataCurta(d)}
              {d === hoje ? " (hoje)" : ""}
            </h2>
            <ul className="flex min-h-[320px] flex-col gap-2 p-2">
              {(porDia.get(d) ?? []).length === 0 ? (
                <li className="mt-4 text-center text-sm text-[#5C636A]">Sem sessões</li>
              ) : (
                (porDia.get(d) ?? []).map((s) => <li key={s.id}>{bloco(s)}</li>)
              )}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

// ─── Desktop, agenda toda: um dia, colunas por profissional ou por sala ─────

function GradePorColuna({
  dias,
  diaAtivo,
  hoje,
  porDia,
  onDia,
  verPor,
  profissionais,
  salas,
  bloco,
}: {
  dias: string[];
  diaAtivo: string;
  hoje: string;
  porDia: Map<string, SessaoClinica[]>;
  onDia: (d: string) => void;
  verPor: VerPor;
  profissionais: Membro[];
  salas: { id: string; name: string; active?: boolean }[];
  bloco: (s: SessaoClinica, compacto?: boolean) => React.ReactNode;
}) {
  const colunas = colunasDaAgenda(porDia.get(diaAtivo) ?? [], verPor, { profissionais, salas });
  return (
    <div className="flex flex-col gap-3">
      <SeletorDeDias dias={dias} diaAtivo={diaAtivo} hoje={hoje} porDia={porDia} onDia={onDia} />
      <h2 className="text-lg font-bold text-gray-900">
        {DIAS_SEMANA_TITULO[diaDaSemanaISO(diaAtivo)]}, {dataCurta(diaAtivo)}
        {diaAtivo === hoje ? " (hoje)" : ""}, por{" "}
        {verPor === "profissional" ? "profissional" : "sala"}
      </h2>
      {colunas.length === 0 ? (
        <p className="text-base text-gray-700">
          {verPor === "sala" ? "Nenhuma sala cadastrada." : "Nenhum profissional na equipe."}
        </p>
      ) : (
        <div
          className="overflow-x-auto rounded-xl bg-white"
          style={{ border: "0.5px solid #E5E7EB" }}
        >
          <div
            className="grid"
            style={{ gridTemplateColumns: `repeat(${colunas.length}, minmax(13rem, 1fr))` }}
          >
            {colunas.map((c, i) => (
              <section
                key={c.id}
                aria-label={c.titulo}
                className={i > 0 ? "border-l border-gray-200" : ""}
              >
                <h3 className="break-words border-b border-gray-200 px-3 py-2 text-base font-semibold text-gray-900">
                  {c.titulo}
                </h3>
                <ul className="flex min-h-[240px] flex-col gap-2 p-2">
                  {c.sessoes.length === 0 ? (
                    <li className="mt-4 text-center text-sm text-[#5C636A]">Livre o dia todo</li>
                  ) : (
                    c.sessoes.map((s) => <li key={s.id}>{bloco(s, verPor === "sala")}</li>)
                  )}
                </ul>
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Painel da sessão (Sheet: role="dialog" e aria-labelledby pelo SheetTitle) ─

/** Motivos do cancelamento pela clínica (ABSENCE_REASONS do contrato). */
const MOTIVOS_CANCELAMENTO: readonly { id: AbsenceReason; rotulo: string }[] = [
  { id: "terapeuta_ausente", rotulo: "Profissional ausente" },
  { id: "feriado", rotulo: "Feriado" },
  { id: "pedido_familia", rotulo: "Pedido da família" },
  { id: "clinica_cancelou", rotulo: "Outro motivo da clínica" },
];

function PainelSessao({
  sessao,
  hoje,
  ehDaPessoa,
  clinicId,
  papel,
  profissional,
  lado,
  onFechar,
  onAlterada,
}: {
  sessao: SessaoClinica;
  hoje: string;
  ehDaPessoa: boolean;
  clinicId: string;
  papel: ReturnType<typeof useClinicaAtual>["papel"];
  profissional: string | null;
  lado: "right" | "bottom";
  onFechar: () => void;
  onAlterada: () => void;
}) {
  const alterarStatus = useAlterarStatus();
  const esp = sessao.specialty
    ? (ESPECIALIDADE_ROTULO[sessao.specialty as Especialidade] ?? null)
    : null;
  const etiquetas = etiquetasDaSessao(sessao, hoje);
  const podePresenca =
    pode.marcarPresenca(papel, ehDaPessoa) && mostraBotoesDePresenca(sessao, hoje);
  const podeCancelar =
    pode.agendar(papel) && sessao.status === "agendada" && sessao.session_date >= hoje;
  const [cancelando, setCancelando] = useState(false);

  return (
    <Sheet open onOpenChange={(v) => !v && onFechar()}>
      <SheetContent
        side={lado}
        className={
          lado === "bottom" ? "max-h-[90dvh] overflow-y-auto" : "w-full overflow-y-auto sm:max-w-md"
        }
      >
        <SheetHeader className="pr-10 text-left">
          <SheetTitle className="break-words text-xl font-bold text-gray-900">
            {cabecalhoDoPainel(
              sessao.patient_name,
              sessao.start_time,
              sessao.duration_minutes,
              profissional,
            )}
          </SheetTitle>
          <SheetDescription className="text-base text-gray-700">
            {diaEData(sessao.session_date)} · {linhaDaSala(sessao)}
          </SheetDescription>
        </SheetHeader>

        <dl className="mt-4 flex flex-col gap-2 text-base">
          <Linha
            rotulo="Tipo"
            valor={TIPO_SESSAO_ROTULO[sessao.session_type as TipoSessao] ?? "Sessão"}
          />
          {esp && <Linha rotulo="Especialidade" valor={esp} />}
          <Linha rotulo="Profissional" valor={profissional ?? "Nome não cadastrado"} />
          <Linha rotulo="Onde" valor={localDaSessao(sessao)} />
          <Linha rotulo="Duração" valor={`${sessao.duration_minutes} minutos`} />
          <Linha rotulo="Situação" valor={rotuloDoStatus(sessao.status)} />
        </dl>

        {etiquetas.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {etiquetas.map((e) => (
              <EtiquetaSessao key={e.texto} e={e} />
            ))}
          </div>
        )}

        {(podePresenca || podeCancelar) && (
          <div className="mt-5 flex flex-col gap-3 border-t border-gray-200 pt-4">
            {podePresenca && (
              <PresencaAcoes
                sessao={sessao}
                papel={papel}
                alterarStatus={alterarStatus}
                onAlterada={onAlterada}
              />
            )}
            {podeCancelar && (
              <button
                type="button"
                onClick={() => setCancelando(true)}
                className="inline-flex min-h-11 items-center justify-center rounded-lg bg-white px-4 text-base font-semibold hover:bg-red-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
                style={{ border: "1px solid #B91C1C", color: "#B91C1C" }}
              >
                Cancelar esta
              </button>
            )}
          </div>
        )}

        {cancelando && (
          <CancelarSessao
            sessao={sessao}
            clinicId={clinicId}
            onFechar={() => setCancelando(false)}
            onCancelada={() => {
              setCancelando(false);
              onAlterada();
              onFechar();
            }}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

function Linha({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="flex items-start gap-3">
      <dt className="w-28 shrink-0 text-gray-700">{rotulo}</dt>
      <dd className="min-w-0 break-words text-gray-900">{valor}</dd>
    </div>
  );
}

function CancelarSessao({
  sessao,
  clinicId,
  onFechar,
  onCancelada,
}: {
  sessao: SessaoClinica;
  clinicId: string;
  onFechar: () => void;
  onCancelada: () => void;
}) {
  const cancelar = useServerFn(cancelSessionServer);
  const [motivo, setMotivo] = useState<AbsenceReason | "">("");
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const confirmar = async () => {
    if (salvando) return;
    if (!motivo) {
      setErro("Escolha o motivo.");
      document.getElementById("cancelar-motivo-0")?.focus();
      return;
    }
    setSalvando(true);
    setErro(null);
    try {
      const res = await cancelar({
        data: { clinicId, sessionId: sessao.id, scope: "esta", by: "clinica", reason: motivo },
        headers: await authHeaders(),
      });
      if (!res.ok) {
        setErro(
          res.error === "erro_interno" || !res.message
            ? "Não conseguimos cancelar. Nada foi alterado. Tente de novo."
            : res.message,
        );
        return;
      }
      toast.success("Sessão cancelada.");
      onCancelada();
    } catch {
      setErro("Não conseguimos cancelar. Nada foi alterado. Tente de novo.");
    } finally {
      setSalvando(false);
    }
  };

  return (
    <AlertDialog open onOpenChange={(v) => !v && onFechar()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-lg text-gray-900">
            Cancelar a sessão de {sessao.patient_name} na {diaEData(sessao.session_date)}? Ela sai
            da agenda.
          </AlertDialogTitle>
          <AlertDialogDescription className="text-base text-gray-700">
            Escolha o motivo do cancelamento.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <fieldset>
          <legend className="sr-only">Motivo</legend>
          <RadioGroup
            value={motivo}
            onValueChange={(v) => {
              setMotivo(v as AbsenceReason);
              setErro(null);
            }}
            aria-describedby={erro ? "cancelar-erro" : undefined}
            className="flex flex-col gap-2"
          >
            {MOTIVOS_CANCELAMENTO.map((m, i) => (
              <label
                key={m.id}
                htmlFor={`cancelar-motivo-${i}`}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 text-base text-gray-900"
                style={{ border: `1px solid ${motivo === m.id ? "#4F46E5" : BORDA_CAMPO}` }}
              >
                <RadioGroupItem id={`cancelar-motivo-${i}`} value={m.id} className="h-5 w-5" />
                {m.rotulo}
              </label>
            ))}
          </RadioGroup>
        </fieldset>
        {erro && (
          <p
            id="cancelar-erro"
            role="alert"
            className="text-base font-medium"
            style={{ color: "#B91C1C" }}
          >
            {erro}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel className="min-h-11 text-base">Voltar</AlertDialogCancel>
          <button
            type="button"
            onClick={() => void confirmar()}
            aria-disabled={salvando || undefined}
            className="inline-flex min-h-11 items-center justify-center rounded-lg px-4 text-base font-semibold text-white"
            style={{ background: "#B91C1C" }}
          >
            {salvando ? "Cancelando..." : "Cancelar sessão"}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// ─── Registrar ausência ─────────────────────────────────────────────────────

function AbsenceModal({
  clinicId,
  profissionais,
  carregandoProfissionais,
  onClose,
  onSuccess,
}: {
  clinicId: string;
  profissionais: Membro[];
  carregandoProfissionais: boolean;
  onClose: () => void;
  onSuccess: () => void;
}) {
  const registerAbsence = useServerFn(registerTherapistAbsenceServer);
  const [therapistId, setTherapistId] = useState("");
  const [date, setDate] = useState(hojeISO());
  const [absenceType, setAbsenceType] = useState<AbsenceType>("doenca");
  const [notes, setNotes] = useState("");
  const [loading, setLoading] = useState(false);
  const [erroCampo, setErroCampo] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  const nome = profissionais.find((p) => p.userId === therapistId)?.nome ?? "";
  const campo =
    "h-11 w-full rounded-lg bg-white px-3 text-base text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;
    setErro(null);
    if (!therapistId) {
      setErroCampo("Escolha na lista quem vai faltar.");
      document.getElementById("ausencia-profissional")?.focus();
      return;
    }
    setLoading(true);
    try {
      const res = await registerAbsence({
        data: {
          clinicId,
          therapistUserId: therapistId,
          absenceType,
          startsOn: date,
          endsOn: date,
          notes: notes || null,
        },
        headers: await authHeaders(),
      });
      if (!res.ok) {
        setErro(
          res.error?.includes("PREMIUM_REQUIRED")
            ? "Registrar ausências faz parte do plano Premium da clínica."
            : "Não conseguimos salvar. Nada se perdeu do que você escreveu. Tente de novo.",
        );
        return;
      }
      onSuccess();
    } catch {
      setErro("Não conseguimos salvar. Nada se perdeu do que você escreveu. Tente de novo.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto">
        <DialogTitle className="pr-8 text-lg font-bold text-gray-900">
          Registrar ausência{nome ? ` de ${nome}` : ""}
        </DialogTitle>
        <DialogDescription className="text-base text-gray-700">
          As sessões agendadas dessa pessoa na data escolhida são canceladas e as reposições são
          criadas.
        </DialogDescription>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label className="text-base font-medium text-gray-900" htmlFor="ausencia-profissional">
              Profissional
            </label>
            <select
              id="ausencia-profissional"
              value={therapistId}
              onChange={(e) => {
                setTherapistId(e.target.value);
                setErroCampo(null);
              }}
              className={campo}
              style={{ border: `1px solid ${erroCampo ? "#B91C1C" : BORDA_CAMPO}` }}
              aria-invalid={erroCampo ? true : undefined}
              aria-describedby={erroCampo ? "ausencia-profissional-erro" : undefined}
            >
              <option value="">
                {carregandoProfissionais ? "Carregando a equipe..." : "Escolher"}
              </option>
              {profissionais.map((p) => (
                <option key={p.userId} value={p.userId}>
                  {p.nome}
                </option>
              ))}
            </select>
            {erroCampo && (
              <p
                id="ausencia-profissional-erro"
                className="text-sm font-medium"
                style={{ color: "#B91C1C" }}
              >
                {erroCampo}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-base font-medium text-gray-900" htmlFor="absenceDate">
              Data da ausência
            </label>
            <input
              id="absenceDate"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={campo}
              style={{ border: `1px solid ${BORDA_CAMPO}` }}
              required
            />
          </div>

          <fieldset className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-base font-medium text-gray-900">Tipo de ausência</legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(Object.keys(ABSENCE_TYPE_LABELS) as AbsenceType[]).map((t) => (
                <button
                  key={t}
                  type="button"
                  aria-pressed={absenceType === t}
                  onClick={() => setAbsenceType(t)}
                  className={[
                    "min-h-11 rounded-lg px-3 text-center text-base font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600",
                    absenceType === t
                      ? "bg-indigo-50 text-indigo-800"
                      : "bg-white text-gray-900 hover:bg-gray-50",
                  ].join(" ")}
                  style={{ border: `1px solid ${absenceType === t ? "#4F46E5" : BORDA_CAMPO}` }}
                >
                  {ABSENCE_TYPE_LABELS[t]}
                </button>
              ))}
            </div>
          </fieldset>

          <div className="flex flex-col gap-1.5">
            <label className="text-base font-medium text-gray-900" htmlFor="absenceNotes">
              Observação interna (não aparece para a família)
            </label>
            <textarea
              id="absenceNotes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={2}
              className="w-full resize-none rounded-lg bg-white px-3 py-2 text-base text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
              style={{ border: `1px solid ${BORDA_CAMPO}` }}
            />
          </div>

          {erro && (
            <p
              role="alert"
              className="rounded-lg px-4 py-3 text-base"
              style={{ background: "#FEF2F2", border: "1px solid #FCA5A5", color: "#B91C1C" }}
            >
              {erro}
            </p>
          )}

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              className={BOTAO_CONTORNO}
              style={{ border: `1px solid ${BORDA_CAMPO}` }}
            >
              Voltar
            </button>
            <button
              type="submit"
              aria-disabled={loading || undefined}
              className="inline-flex min-h-11 items-center justify-center rounded-lg px-4 text-base font-semibold text-white"
              style={{ background: "#B91C1C" }}
            >
              {loading ? "Registrando..." : "Confirmar e avisar as famílias"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
