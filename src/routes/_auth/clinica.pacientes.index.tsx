import { useMemo, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Plus, Search } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useClinicaAtual } from "@/components/clinica/fatia1/useClinicaAtual";
import { pode } from "@/components/clinica/fatia1/papeis";
import { ErroDeCarga } from "@/components/clinica/fatia1/SemPermissao";
import {
  ESPECIALIDADES,
  ESPECIALIDADE_ROTULO,
  type Especialidade,
} from "@/components/clinica/fatia1/glossario";
import { hojeISO } from "@/components/clinica/fatia1/hoje";
import {
  chavesPacientes,
  usePacientesGateway,
} from "@/components/clinica/fatia1/pacientes-gateway";
import type {
  AbaListaPacientes,
  PacienteResumo,
} from "@/components/clinica/fatia1/pacientes-contrato";
import {
  TEXTOS_LISTA,
  filtrarPacientes,
  textoSemResultado,
} from "@/components/clinica/fatia1/pacientes";
import { PacienteLinhaConteudo } from "@/components/clinica/fatia1/PacienteLinha";
import {
  AvisoInline,
  CLASSE_BOTAO_PRIMARIO,
  CLASSE_BOTAO_SECUNDARIO,
  CLASSE_INPUT,
  COR_APOIO_FORA_DO_CARTAO,
  Carregando,
  ESTILO_BOTAO_SECUNDARIO,
  ESTILO_CARTAO,
  ESTILO_INPUT,
} from "@/components/clinica/fatia1/pacientes-ui";

type Aba = "em_atendimento" | "fila" | "arquivados";
const ABAS: readonly Aba[] = ["em_atendimento", "fila", "arquivados"];

export const Route = createFileRoute("/_auth/clinica/pacientes/")({
  validateSearch: (s: Record<string, unknown>): { aba?: Aba } =>
    ABAS.includes(s.aba as Aba) ? { aba: s.aba as Aba } : {},
  head: () => ({
    meta: [{ title: "Pacientes — Clínica TEAmo" }],
  }),
  component: PacientesLista,
});

// T2. Achar uma criança pelo nome e saber se a família está conectada.
function PacientesLista() {
  const { clinicId, papel, carregando, erro, tentarDeNovo } = useClinicaAtual();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/clinica/pacientes/" });
  const veFila = pode.verFila(papel);
  const podeCriar = pode.editarPaciente(papel);
  const aba: Aba =
    search.aba === "fila" && !veFila ? "em_atendimento" : (search.aba ?? "em_atendimento");

  const trocarAba = (nova: string) =>
    void navigate({ search: nova === "em_atendimento" ? {} : { aba: nova as Aba }, replace: true });

  if (erro) {
    return (
      <div className="mx-auto w-full max-w-[1100px] px-4 py-5 md:px-6">
        <ErroDeCarga oque="os dados da clínica" onTentar={tentarDeNovo} />
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-4 px-4 py-5 md:px-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-gray-900">{TEXTOS_LISTA.titulo}</h1>
        {podeCriar && (
          <Link to="/clinica/pacientes/novo" className={CLASSE_BOTAO_PRIMARIO}>
            <Plus size={18} aria-hidden="true" />
            {TEXTOS_LISTA.novo}
          </Link>
        )}
      </header>

      <Tabs value={aba} onValueChange={trocarAba} className="flex min-w-0 flex-col gap-3">
        <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
          <TabsList className="h-auto w-max gap-1 bg-gray-100 p-1">
            <TabsTrigger
              value="em_atendimento"
              className="min-h-11 px-4 text-base text-gray-700 data-[state=active]:text-gray-900"
            >
              Em atendimento
            </TabsTrigger>
            {veFila && (
              <TabsTrigger
                value="fila"
                className="min-h-11 px-4 text-base text-gray-700 data-[state=active]:text-gray-900"
              >
                Fila de espera
              </TabsTrigger>
            )}
            <TabsTrigger
              value="arquivados"
              className="min-h-11 px-4 text-base text-gray-700 data-[state=active]:text-gray-900"
            >
              Arquivados
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent value="em_atendimento" className="mt-0">
          {aba === "em_atendimento" && (
            <ListaDaAba
              clinicId={clinicId}
              aba="em_atendimento"
              carregandoClinica={carregando}
              podeCriar={podeCriar}
              veFila={veFila}
              aoVerFila={() => trocarAba("fila")}
            />
          )}
        </TabsContent>
        {veFila && (
          <TabsContent value="fila" className="mt-0">
            <section
              aria-labelledby="fila-titulo"
              className="flex flex-col gap-3 rounded-xl bg-white p-4"
              style={ESTILO_CARTAO}
            >
              <h2 id="fila-titulo" className="text-lg font-semibold text-gray-900">
                Fila de espera
              </h2>
              <p className="text-base text-gray-700">
                Veja quem pediu vaga, acompanhe a avaliação e aprove novas famílias.
              </p>
              <Link to="/clinica/fila" className={CLASSE_BOTAO_PRIMARIO + " w-full sm:w-fit"}>
                Abrir a fila de espera
                <ChevronRight size={18} aria-hidden="true" />
              </Link>
            </section>
          </TabsContent>
        )}
        <TabsContent value="arquivados" className="mt-0">
          {aba === "arquivados" && (
            <ListaDaAba
              clinicId={clinicId}
              aba="arquivados"
              carregandoClinica={carregando}
              podeCriar={false}
              veFila={false}
              aoVerFila={() => undefined}
            />
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
}

function ListaDaAba({
  clinicId,
  aba,
  carregandoClinica,
  podeCriar,
  veFila,
  aoVerFila,
}: {
  clinicId: string;
  aba: AbaListaPacientes;
  carregandoClinica: boolean;
  podeCriar: boolean;
  veFila: boolean;
  aoVerFila: () => void;
}) {
  const gateway = usePacientesGateway();
  const [busca, setBusca] = useState("");
  const [especialidade, setEspecialidade] = useState<Especialidade | "">("");
  const [soSemFamilia, setSoSemFamilia] = useState(false);
  const hoje = hojeISO();

  const query = useQuery({
    queryKey: chavesPacientes.lista(clinicId, aba),
    enabled: !!clinicId,
    staleTime: 30_000,
    queryFn: async () => {
      const r = await gateway.listar({ clinicId, aba });
      // Falha de rede ou interna: "Tentar de novo". Recusa do servidor: a mensagem dele.
      if (!r.ok && r.erro === "falha") throw new Error(r.erro);
      return r;
    },
  });

  const pacientes = useMemo<PacienteResumo[]>(
    () => (query.data?.ok ? query.data.pacientes : []),
    [query.data],
  );
  // Filtros só aparecem quando o servidor informa o dado (nada de "não sei" virar "não").
  const temEspecialidades = pacientes.some((p) => (p.especialidades ?? []).length > 0);
  const temFamilia = pacientes.some((p) => p.familiaConectada !== undefined);
  const visiveis = useMemo(
    () =>
      filtrarPacientes(pacientes, {
        busca,
        especialidade: especialidade || null,
        soFamiliaNaoConectada: soSemFamilia,
      }),
    [pacientes, busca, especialidade, soSemFamilia],
  );

  if (carregandoClinica || query.isLoading) {
    return <Carregando rotulo="Carregando pacientes" onTentar={() => void query.refetch()} />;
  }
  if (query.isError)
    return <ErroDeCarga oque="os pacientes" onTentar={() => void query.refetch()} />;
  if (query.data && !query.data.ok)
    return <AvisoInline>{query.data.mensagem ?? TEXTOS_LISTA.erroCarregar}</AvisoInline>;

  if (pacientes.length === 0) {
    if (aba === "arquivados") {
      return (
        <p className="text-base" style={{ color: COR_APOIO_FORA_DO_CARTAO }}>
          {TEXTOS_LISTA.arquivadosVazio}
        </p>
      );
    }
    return (
      <section
        className="flex flex-col items-start gap-4 rounded-xl bg-white p-5"
        style={ESTILO_CARTAO}
      >
        <p className="text-base text-gray-900">{TEXTOS_LISTA.vazio}</p>
        <div className="flex flex-wrap gap-2">
          {podeCriar && (
            <Link to="/clinica/pacientes/novo" className={CLASSE_BOTAO_PRIMARIO}>
              {TEXTOS_LISTA.novo}
            </Link>
          )}
          {veFila && (
            <button
              type="button"
              onClick={aoVerFila}
              className={CLASSE_BOTAO_SECUNDARIO}
              style={ESTILO_BOTAO_SECUNDARIO}
            >
              {TEXTOS_LISTA.verFila}
            </button>
          )}
        </div>
      </section>
    );
  }

  const idBusca = `busca-pacientes-${aba}`;
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 md:flex-row md:items-end">
        <div className="flex flex-1 flex-col gap-1.5">
          <label htmlFor={idBusca} className="text-base font-medium text-gray-900">
            {TEXTOS_LISTA.busca}
          </label>
          <div className="relative">
            <Search
              size={18}
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-700"
            />
            <input
              id={idBusca}
              type="search"
              autoComplete="off"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              className={CLASSE_INPUT + " pl-10"}
              style={ESTILO_INPUT}
            />
          </div>
        </div>
        {temEspecialidades && (
          <div className="flex flex-col gap-1.5 md:w-56">
            <label htmlFor={`${idBusca}-esp`} className="text-base font-medium text-gray-900">
              Especialidade
            </label>
            <select
              id={`${idBusca}-esp`}
              value={especialidade}
              onChange={(e) => setEspecialidade(e.target.value as Especialidade | "")}
              className={CLASSE_INPUT}
              style={ESTILO_INPUT}
            >
              <option value="">Todas</option>
              {ESPECIALIDADES.map((e) => (
                <option key={e} value={e}>
                  {ESPECIALIDADE_ROTULO[e]}
                </option>
              ))}
            </select>
          </div>
        )}
        {temFamilia && (
          <label className="flex min-h-11 cursor-pointer items-center gap-3 text-base text-gray-900">
            <input
              type="checkbox"
              checked={soSemFamilia}
              onChange={(e) => setSoSemFamilia(e.target.checked)}
              className="h-5 w-5 accent-indigo-600"
            />
            Só {TEXTOS_LISTA.familiaNaoConectada.toLowerCase()}
          </label>
        )}
      </div>

      <p aria-live="polite" className="sr-only">
        {visiveis.length === 1
          ? "1 paciente encontrado"
          : `${visiveis.length} pacientes encontrados`}
      </p>

      {visiveis.length === 0 ? (
        <p className="text-base" style={{ color: COR_APOIO_FORA_DO_CARTAO }}>
          {busca.trim() ? textoSemResultado(busca) : "Nenhum paciente com esses filtros."}
        </p>
      ) : (
        <ul
          aria-label={aba === "arquivados" ? "Pacientes arquivados" : "Pacientes em atendimento"}
          className="flex flex-col gap-2 md:gap-0 md:divide-y md:divide-gray-200 md:overflow-hidden md:rounded-xl md:border-[0.5px] md:border-[#E5E7EB] md:bg-white"
        >
          {visiveis.map((p) => (
            <li
              key={p.id}
              className="rounded-xl border-[0.5px] border-[#E5E7EB] bg-white md:rounded-none md:border-0"
            >
              <Link
                to="/clinica/pacientes/$pacienteId"
                params={{ pacienteId: p.id }}
                className="flex min-h-11 items-center gap-3 px-4 py-3 hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-600"
              >
                <PacienteLinhaConteudo paciente={p} hoje={hoje} />
                <ChevronRight size={18} aria-hidden="true" className="shrink-0 text-gray-700" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
