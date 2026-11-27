// ─── Novo agendamento (doc 52, T8; DX-04 conflito e DX-05 sem cobertura) ─────
// Dialog no desktop e Drawer de tela cheia em 3 passos no celular, com o mesmo
// conteúdo. As regras puras ficam em agendamento.ts e novoAgendamentoRegras.ts.
// Salvar: scheduleSessionsServer (parte A). Cobertura: parte D
// (suggestSessionCoverageServer, <SaldoAutorizacao/>, <AvisoCobertura/>,
// linkSessionAuthorizationServer e decideSessionCoverageServer).

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, ChevronsUpDown } from "lucide-react";
import { toast } from "sonner";
import { useIsMobile } from "@/hooks/use-mobile";
import { authHeaders } from "@/lib/auth-headers";
import { todayISODate } from "@/lib/date";
import { createClinicRoomServer } from "@/lib/clinic-agenda.functions";
import { listSessionsServer, scheduleSessionsServer } from "@/lib/clinic-agenda-f1.functions";
import { getPatientServer, listPatientsServer } from "@/lib/clinic-patients.functions";
import {
  decideSessionCoverageServer,
  linkSessionAuthorizationServer,
  suggestSessionCoverageServer,
} from "@/lib/clinic-insurance.functions";
import type { PayerType, SlotConflict, Specialty } from "@/types/fatia1";
import type { AuthorizationOption } from "@/types/clinic-financial";
import { AvisoCobertura } from "@/components/clinica/convenio/AvisoCobertura";
import { SaldoAutorizacao } from "@/components/clinica/convenio/SaldoAutorizacao";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Drawer, DrawerContent, DrawerDescription, DrawerTitle } from "@/components/ui/drawer";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { formatDateBR, formatSaldo, specialtyLabel } from "@/lib/clinic-insurance.rules";
import {
  datasComConflito,
  diaEData,
  encontrarConflitos,
  gerarDatas,
  horaCurta,
  listaDeDatas,
  mensagensDeConflito,
  resumoDoAgendamento,
  SEMANAS_MAX,
  type Conflito,
  type SessaoExistente,
} from "./agendamento";
import {
  paraSessaoExistente,
  useMembros,
  useSalas,
  useSessoesIntervalo,
  type Membro,
} from "./dadosDaClinica";
import {
  DIAS_SEMANA_TITULO,
  DURACOES_MIN,
  ESPECIALIDADE_ROTULO,
  ESPECIALIDADES,
  LOCAL_ROTULO,
  TIPO_SESSAO_ROTULO,
  type Especialidade,
  type LocalSessao,
  type TipoSessao,
} from "./glossario";
import { pode, type PapelClinica } from "./papeis";
import { chaveDoSaldo, invalidarPlano } from "./PresencaAcoes";
import type { EscolhaDeCobertura } from "./presenca";
import { ErroDeCarga } from "./SemPermissao";
import {
  blocosDeCriacao,
  CAMPOS_DO_PASSO,
  diasNoIntervalo,
  entradaDoBloco,
  ENDERECO_MAX,
  ERRO_CONFLITO,
  errosDoPasso,
  filtrarPorNome,
  formularioInicial,
  opcoesParaEscolher,
  PAPEIS_QUE_ATENDEM,
  pedidoDoFormulario,
  planoDeCriacao,
  primeiroCampoComErro,
  salasAtivas,
  temDataEHora,
  textoDeSucesso,
  textoDoConflito,
  textoDoErroAoSalvar,
  usaPlano,
  validarFormulario,
  type BlocoDeCriacao,
  type CampoAgendamento,
  type ErrosDoFormulario,
  type FormularioAgendamento,
  type ResultadoDaData,
} from "./novoAgendamentoRegras";

// Reexporta as regras puras que outras telas e os testes usam.
export {
  blocosDeCriacao,
  entradaDoBloco,
  filtrarPorNome,
  formularioInicial,
  pedidoDoFormulario,
  planoDeCriacao,
  textoDeSucesso,
  textoDoErroAoSalvar,
  validarFormulario,
} from "./novoAgendamentoRegras";

// ─── Estilos comuns (seção 2.3 e 2.4) ───────────────────────────────────────

const CAMPO =
  "h-11 w-full rounded-lg border border-[#8A9199] bg-white px-3 text-base text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-1 aria-[invalid=true]:border-[#B91C1C]";
const BOTAO_PRIMARIO =
  "inline-flex min-h-11 items-center justify-center rounded-lg bg-indigo-600 px-5 text-base font-semibold text-white hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 aria-disabled:cursor-not-allowed aria-disabled:opacity-60";
const BOTAO_SECUNDARIO =
  "inline-flex min-h-11 items-center justify-center rounded-lg border border-[#8A9199] bg-white px-4 text-base font-semibold text-gray-900 hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2";
const COR_ERRO = { color: "#B91C1C" } as const;

const ID: Record<CampoAgendamento, string> = {
  patientId: "na-crianca",
  especialidade: "na-especialidade",
  therapistId: "na-profissional",
  roomId: "na-sala",
  endereco: "na-endereco",
  diaDaSemana: "na-dia",
  horario: "na-horario",
  aPartirDe: "na-a-partir-de",
  semanas: "na-semanas",
};

function passoDoCampo(c: CampoAgendamento): 1 | 2 | 3 {
  return (([1, 2, 3] as const).find((p) => CAMPOS_DO_PASSO[p].includes(c)) ?? 1) as 1 | 2 | 3;
}

// ─── Componente ─────────────────────────────────────────────────────────────

export type NovoAgendamentoProps = {
  clinicId: string;
  papel: PapelClinica | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Criança já escolhida (ex.: vindo da ficha do paciente). */
  patientIdInicial?: string;
  onMarcado?: (quantidade: number) => void;
};

export function NovoAgendamento(props: NovoAgendamentoProps) {
  const isMobile = useIsMobile();
  if (!pode.agendar(props.papel)) return null;
  if (isMobile) {
    return (
      <Drawer open={props.open} onOpenChange={props.onOpenChange}>
        <DrawerContent className="mt-0 h-[100dvh] max-h-[100dvh] rounded-none">
          <FormularioNovoAgendamento {...props} variante="drawer" />
        </DrawerContent>
      </Drawer>
    );
  }
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className="flex max-h-[90vh] max-w-xl flex-col gap-0 overflow-hidden p-0">
        <FormularioNovoAgendamento {...props} variante="dialog" />
      </DialogContent>
    </Dialog>
  );
}

type Paciente = {
  id: string;
  name: string;
  payerType: PayerType | null;
  specialties: Specialty[];
};

function usePacientes(clinicId: string, habilitado: boolean) {
  const list = useServerFn(listPatientsServer);
  return useQuery({
    queryKey: ["clinicPatientsFatia1Agenda", clinicId],
    enabled: !!clinicId && habilitado,
    staleTime: 60_000,
    queryFn: async (): Promise<Paciente[]> => {
      const res = await list({ data: { clinicId }, headers: await authHeaders() });
      if (!res.ok) throw new Error(res.message);
      return res.data
        .filter((p) => !p.archived && p.careStatus !== "alta")
        .map((p) => ({
          id: p.id,
          name: p.fullName,
          payerType: p.payerType,
          specialties: p.specialties,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
    },
  });
}

/** Responsáveis financeiros da criança (aceite do "particular"). */
function useResponsaveis(clinicId: string, patientId: string, habilitado: boolean) {
  const get = useServerFn(getPatientServer);
  return useQuery({
    queryKey: ["clinicPatientGuardiansFatia1", clinicId, patientId],
    enabled: !!clinicId && !!patientId && habilitado,
    staleTime: 60_000,
    retry: false,
    queryFn: async (): Promise<{ id: string; name: string }[]> => {
      const res = await get({ data: { clinicId, patientId }, headers: await authHeaders() });
      if (!res.ok) throw new Error(res.message);
      const financeiros = res.data.guardians.filter((g) => g.isFinancialGuardian);
      return (financeiros.length ? financeiros : res.data.guardians).map((g) => ({
        id: g.id,
        name: g.fullName,
      }));
    },
  });
}

type ConflitoDoServidor = { texto: string; conflito: SlotConflict | null };

function FormularioNovoAgendamento({
  clinicId,
  papel,
  open,
  onOpenChange,
  patientIdInicial,
  onMarcado,
  variante,
}: NovoAgendamentoProps & { variante: "dialog" | "drawer" }) {
  const hoje = todayISODate();
  const emPassos = variante === "drawer";
  const queryClient = useQueryClient();
  const agendar = useServerFn(scheduleSessionsServer);
  const listarSessoes = useServerFn(listSessionsServer);
  const sugerir = useServerFn(suggestSessionCoverageServer);
  const ligar = useServerFn(linkSessionAuthorizationServer);
  const decidir = useServerFn(decideSessionCoverageServer);

  const [f, setF] = useState<FormularioAgendamento>(() =>
    formularioInicial(hoje, patientIdInicial ?? ""),
  );
  const [erros, setErros] = useState<ErrosDoFormulario>({});
  const [passo, setPasso] = useState<1 | 2 | 3>(1);
  const [fase, setFase] = useState<"formulario" | "cobertura">("formulario");
  const [pular, setPular] = useState<{ chave: string; datas: string[] }>({ chave: "", datas: [] });
  const [verConflitos, setVerConflitos] = useState(false);
  const [senhaEscolhida, setSenhaEscolhida] = useState("");
  const [conflitoServidor, setConflitoServidor] = useState<ConflitoDoServidor | null>(null);
  const [erroGeral, setErroGeral] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [focar, setFocar] = useState<string | null>(null);

  useEffect(() => {
    if (open && patientIdInicial) setF((v) => ({ ...v, patientId: patientIdInicial }));
  }, [open, patientIdInicial]);

  useEffect(() => {
    if (!focar) return;
    const el = document.getElementById(focar);
    if (el) {
      el.focus();
      setFocar(null);
    }
  }, [focar, passo, fase]);

  // ─── Dados ────────────────────────────────────────────────────────────────
  const pacientesQ = usePacientes(clinicId, open);
  const membrosQ = useMembros(clinicId);
  const salasQ = useSalas(clinicId);
  const pacientes = pacientesQ.data ?? [];
  const salas = useMemo(() => salasAtivas(salasQ.data ?? []), [salasQ.data]);
  const profissionais = useMemo(() => {
    const todos = (membrosQ.data ?? []).filter((m) =>
      (PAPEIS_QUE_ATENDEM as readonly string[]).includes(m.papel),
    );
    if (!f.especialidade) return todos;
    // Filtra pela especialidade; quem não tem especialidade cadastrada continua na lista.
    return todos.filter((m) => !m.especialidade || m.especialidade === f.especialidade);
  }, [membrosQ.data, f.especialidade]);

  const crianca = pacientes.find((p) => p.id === f.patientId) ?? null;
  const profissional = (membrosQ.data ?? []).find((m) => m.userId === f.therapistId) ?? null;
  const sala = salas.find((s) => s.id === f.roomId) ?? null;

  // Criança com uma só especialidade no cadastro: já vem escolhida.
  useEffect(() => {
    if (crianca && !f.especialidade && crianca.specialties.length === 1)
      setF((v) => ({ ...v, especialidade: crianca.specialties[0] as Especialidade }));
  }, [crianca, f.especialidade]);

  const pedido = pedidoDoFormulario(f, {
    crianca: crianca?.name ?? "",
    profissional: profissional?.nome ?? "",
    sala: sala?.name ?? null,
  });
  const datas = useMemo(
    () => (temDataEHora(f) ? gerarDatas(pedido) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [f.diaDaSemana, f.horario, f.aPartirDe, f.repetir, f.semanas],
  );

  // Datas puladas só valem para a mesma combinação de campos que gerou o conflito.
  const chave = [
    f.patientId,
    f.therapistId,
    f.local,
    f.roomId,
    f.diaDaSemana,
    f.horario,
    f.duracao,
    f.aPartirDe,
    f.repetir,
    f.semanas,
  ].join("|");
  const pularEfetivo = pular.chave === chave ? pular.datas : [];
  const datasAtivas = datas.filter((d) => !pularEfetivo.includes(d));

  const sessoesQ = useSessoesIntervalo(
    clinicId,
    datas[0] ?? "",
    datas.length ? diasNoIntervalo(datas[0], datas[datas.length - 1]) : 1,
    { habilitado: open && datas.length > 0 },
  );
  const existentesDe = (lista: typeof sessoesQ.data): SessaoExistente[] =>
    (lista ?? []).map(paraSessaoExistente);
  const existentes = existentesDe(sessoesQ.data);

  const prontoParaConflito = datas.length > 0 && !!f.therapistId && !!sessoesQ.data;
  const conflitos: Conflito[] = prontoParaConflito
    ? encontrarConflitos(pedido, datasAtivas, existentes)
    : [];
  const mensagens = prontoParaConflito
    ? mensagensDeConflito(pedido, datasAtivas, conflitos, existentes, salas)
    : [];
  const datasConflito = datasComConflito(conflitos);
  const livres = datasAtivas.length - datasConflito.length;

  // ─── Cobertura (parte D) ──────────────────────────────────────────────────
  // encaixe D: suggestSessionCoverageServer antes de salvar; <SaldoAutorizacao/>
  // no resumo e <AvisoCobertura/> quando alguma data fica sem cobertura.
  const perguntaAoPlano =
    open &&
    usaPlano(crianca?.payerType) &&
    !!f.especialidade &&
    datasAtivas.length > 0 &&
    (papel === "coordinator" || papel === "receptionist");
  const sugestaoQ = useQuery({
    queryKey: [
      "clinic-insurance-suggest",
      clinicId,
      f.patientId,
      f.especialidade,
      datasAtivas.join(","),
    ],
    enabled: perguntaAoPlano,
    retry: false,
    staleTime: 15_000,
    queryFn: async () => {
      const res = await sugerir({
        data: {
          clinicId,
          patientId: f.patientId,
          specialty: f.especialidade as Specialty,
          dates: datasAtivas,
        },
        headers: await authHeaders(),
      });
      if (!res.ok) throw new Error(res.error);
      return res;
    },
  });
  const sugestao = perguntaAoPlano ? (sugestaoQ.data ?? null) : null;
  const opcoesEscolher = opcoesParaEscolher(sugestao?.results);
  const responsaveisQ = useResponsaveis(clinicId, f.patientId, fase === "cobertura");
  const outrasSenhas: AuthorizationOption[] = useMemo(() => {
    if (!sugestao?.warning) return [];
    const descobertas = sugestao.warning.uncoveredDates;
    const primeira = descobertas[0] ?? "";
    const ultima = descobertas[descobertas.length - 1] ?? "";
    return sugestao.balances
      .filter(
        (b) =>
          !b.renewedBy &&
          b.sessionsRemaining > 0 &&
          b.validFrom <= ultima &&
          b.validUntil >= primeira,
      )
      .map((b) => ({
        authorizationId: b.authorizationId,
        specialty: b.specialty,
        validFrom: b.validFrom,
        validUntil: b.validUntil,
        sessionsRemaining: b.sessionsRemaining,
        sessionsAuthorized: b.sessionsAuthorized,
      }));
  }, [sugestao]);

  const resumo = resumoDoAgendamento(pedido, datasAtivas);

  // ─── Ações ────────────────────────────────────────────────────────────────
  const mudar = <K extends keyof FormularioAgendamento>(
    campo: K,
    valor: FormularioAgendamento[K],
  ) => {
    setF((v) => ({ ...v, [campo]: valor }));
    setErroGeral(null);
    setConflitoServidor(null);
    if (campo in ID) setErros((e) => ({ ...e, [campo]: undefined }));
  };

  const mostrarErros = (e: ErrosDoFormulario) => {
    setErros(e);
    const primeiro = primeiroCampoComErro(e);
    if (!primeiro) return;
    if (emPassos) setPasso(passoDoCampo(primeiro));
    setFocar(ID[primeiro]);
  };

  const avancar = () => {
    const e = errosDoPasso(validarFormulario(f, hoje), passo);
    if (Object.keys(e).length) {
      mostrarErros({ ...erros, ...e });
      return;
    }
    setPasso((p) => (p < 3 ? ((p + 1) as 2 | 3) : p));
  };

  const voltarPasso = () => setPasso((p) => (p > 1 ? ((p - 1) as 1 | 2) : p));

  const falhar = (texto: string) => {
    setErroGeral(texto);
    setFocar("na-erro-geral");
  };

  /** Verificação de conflito com dados novos. Sem ela, nada é salvo. */
  const verificar = async (): Promise<boolean> => {
    const r = await sessoesQ.refetch();
    if (r.isError || !r.data) {
      falhar(ERRO_CONFLITO);
      return false;
    }
    const novos = encontrarConflitos(pedido, datasAtivas, existentesDe(r.data));
    if (novos.length > 0) {
      if (emPassos) setPasso(3);
      setFase("formulario");
      setFocar("na-conflitos");
      return false;
    }
    return true;
  };

  /** Pergunta a D de novo (dados frescos). null = não usa plano ou D não respondeu. */
  const sugestaoFresca = async () => {
    if (!perguntaAoPlano) return null;
    const r = await sugestaoQ.refetch();
    return r.data ?? null;
  };

  const aoMarcar = async () => {
    if (salvando) return;
    setErroGeral(null);
    setConflitoServidor(null);
    const e = validarFormulario(f, hoje);
    if (Object.keys(e).length) {
      mostrarErros(e);
      return;
    }
    setSalvando(true);
    try {
      if (!(await verificar())) return;
      const s = await sugestaoFresca();
      if (s && (s.warning || opcoesParaEscolher(s.results).length > 0)) {
        setFase("cobertura");
        setFocar("na-cobertura-titulo");
        return;
      }
      await criar(s?.results ?? null, null);
    } finally {
      setSalvando(false);
    }
  };

  /** Continuar depois do aviso (ou da escolha da senha). */
  const aoContinuar = async (escolha: EscolhaDeCobertura | null) => {
    if (salvando) return;
    if (opcoesEscolher.length > 0 && !senhaEscolhida) {
      setFocar("na-senha");
      return;
    }
    setSalvando(true);
    try {
      if (!(await verificar())) return;
      await criar(sugestao?.results ?? null, escolha);
    } finally {
      setSalvando(false);
    }
  };

  /** Liga as sessões criadas à senha ou grava a decisão (parte D). Devolve quantas falharam. */
  const depoisDeCriar = async (
    bloco: BlocoDeCriacao,
    headers: Awaited<ReturnType<typeof authHeaders>>,
  ): Promise<number> => {
    const pendentes = bloco.itens.filter((i) => i.depois);
    if (pendentes.length === 0) return 0;
    const lista = await listarSessoes({
      data: {
        clinicId,
        from: bloco.inicio,
        to: bloco.fim,
        patientId: f.patientId,
        therapistUserId: f.therapistId,
      },
      headers,
    });
    if (!lista.ok) return pendentes.length;
    const idDaData = new Map(
      lista.data
        .filter((s) => s.status === "agendada" && s.startTime.slice(0, 5) === f.horario)
        .map((s) => [s.date, s.id]),
    );
    let falhas = 0;
    const decisoes = new Map<
      string,
      { ids: string[]; d: NonNullable<(typeof pendentes)[0]["depois"]> }
    >();
    for (const item of pendentes) {
      const id = idDaData.get(item.data);
      const d = item.depois!;
      if (!id) {
        falhas++;
        continue;
      }
      if (d.tipo === "ligar") {
        try {
          const r = await ligar({
            data: { clinicId, sessionId: id, authorizationId: d.authorizationId },
            headers,
          });
          if (!r.ok) falhas++;
        } catch {
          falhas++;
        }
      } else {
        const k = JSON.stringify(d);
        const atual = decisoes.get(k) ?? { ids: [], d };
        atual.ids.push(id);
        decisoes.set(k, atual);
      }
    }
    for (const { ids, d } of decisoes.values()) {
      if (d.tipo !== "decidir") continue;
      try {
        const r = await decidir({
          data: {
            clinicId,
            sessionIds: ids,
            choice: d.choice,
            reason: d.reason,
            familyAgreed: d.familyAgreed,
          },
          headers,
        });
        if (!r.ok) falhas += ids.length;
      } catch {
        falhas += ids.length;
      }
    }
    return falhas;
  };

  const criar = async (results: ResultadoDaData[] | null, escolha: EscolhaDeCobertura | null) => {
    const plano = planoDeCriacao(
      datasAtivas,
      results,
      escolha,
      senhaEscolhida || null,
      responsaveisQ.data ?? [],
    );
    if (plano.length === 0) {
      falhar("Com essas escolhas, nenhuma sessão fica para marcar. Volte e mude a opção.");
      return;
    }
    const blocos = blocosDeCriacao(plano);
    const headers = await authHeaders();
    let criadas = 0;
    let semPlano = 0;
    const feitas: string[] = [];
    let erro: string | null = null;
    for (const b of blocos) {
      try {
        const res = await agendar({ data: entradaDoBloco(clinicId, f, b), headers });
        if (!res.ok) {
          if (res.error === "conflito_horario") {
            setConflitoServidor({
              texto: res.conflict ? textoDoConflito(res.conflict) : res.message,
              conflito: res.conflict ?? null,
            });
            erro = "conflito";
          } else {
            erro = textoDoErroAoSalvar(res);
          }
          break;
        }
        criadas += res.data.created;
        feitas.push(...b.datas);
        semPlano += await depoisDeCriar(b, headers).catch(() => b.itens.length);
      } catch {
        erro = textoDoErroAoSalvar(null);
        break;
      }
    }

    if (feitas.length > 0) {
      void queryClient.invalidateQueries({ queryKey: ["clinicSessions"] });
      invalidarPlano(queryClient, clinicId);
      void queryClient.invalidateQueries({ queryKey: chaveDoSaldo(clinicId) });
    }

    if (erro !== null) {
      setFase("formulario");
      if (emPassos) setPasso(3);
      if (feitas.length > 0) {
        const faltam = plano.map((p) => p.data).filter((d) => !feitas.includes(d));
        falhar(
          `${textoDeSucesso(criadas)} Não conseguimos marcar ${faltam.length === 1 ? "a de" : "as de"} ${listaDeDatas(faltam)}. Tente de novo para ${faltam.length === 1 ? "essa data" : "essas datas"}.`,
        );
      } else if (erro === "conflito") {
        setFocar("na-conflitos");
      } else {
        falhar(erro);
      }
      return;
    }

    toast.success(textoDeSucesso(criadas));
    if (semPlano > 0) {
      toast.warning(
        semPlano === 1
          ? "1 sessão foi marcada, mas não conseguimos ligá-la ao plano. Confira em Convênios."
          : `${semPlano} sessões foram marcadas, mas não conseguimos ligá-las ao plano. Confira em Convênios.`,
      );
    }
    onMarcado?.(criadas);
    // Limpa para o próximo agendamento e fecha.
    setF(formularioInicial(hoje));
    setErros({});
    setPasso(1);
    setFase("formulario");
    setPular({ chave: "", datas: [] });
    setSenhaEscolhida("");
    setConflitoServidor(null);
    onOpenChange(false);
  };

  // ─── Seções ───────────────────────────────────────────────────────────────
  const erroProps = (c: CampoAgendamento) => ({
    "aria-invalid": erros[c] ? true : undefined,
    "aria-describedby": erros[c] ? `${ID[c]}-erro` : undefined,
  });

  const secaoQuem = (
    <Secao titulo="Quem e o quê" esconderTitulo={emPassos}>
      <Campo id={ID.patientId} rotulo="Criança" erro={erros.patientId}>
        {pacientesQ.isError ? (
          <ErroDeCarga oque="a lista de crianças" onTentar={() => void pacientesQ.refetch()} />
        ) : (
          <Combobox
            id={ID.patientId}
            itens={pacientes}
            valor={f.patientId}
            chave={(p) => p.id}
            nome={(p) => p.name}
            onEscolher={(id) => {
              mudar("patientId", id);
              mudar("especialidade", "");
            }}
            carregando={pacientesQ.isLoading}
            vazio="Nenhum paciente em atendimento. Cadastre em Pacientes."
            {...erroProps("patientId")}
          />
        )}
      </Campo>

      <Campo id={ID.especialidade} rotulo="Especialidade" erro={erros.especialidade}>
        <select
          id={ID.especialidade}
          className={CAMPO}
          value={f.especialidade}
          onChange={(e) => {
            const esp = e.target.value as Especialidade | "";
            mudar("especialidade", esp);
            // Quem já estava escolhido e atende outra especialidade sai da escolha.
            if (esp && profissional?.especialidade && profissional.especialidade !== esp)
              mudar("therapistId", "");
          }}
          {...erroProps("especialidade")}
        >
          <option value="">Escolher</option>
          {ESPECIALIDADES.map((esp) => (
            <option key={esp} value={esp}>
              {ESPECIALIDADE_ROTULO[esp]}
            </option>
          ))}
        </select>
      </Campo>

      <Campo id={ID.therapistId} rotulo="Profissional" erro={erros.therapistId}>
        {membrosQ.isError ? (
          <ErroDeCarga oque="a lista de profissionais" onTentar={() => void membrosQ.refetch()} />
        ) : (
          <Combobox<Membro>
            id={ID.therapistId}
            itens={profissionais}
            valor={f.therapistId}
            chave={(m) => m.userId}
            nome={(m) => m.nome}
            apoio={(m) =>
              m.especialidade
                ? (ESPECIALIDADE_ROTULO[m.especialidade as Especialidade] ?? null)
                : null
            }
            onEscolher={(id) => mudar("therapistId", id)}
            carregando={membrosQ.isLoading}
            vazio={
              f.especialidade
                ? "Ninguém da equipe atende essa especialidade. Escolha outra especialidade."
                : "Ninguém da equipe atende ainda. A coordenação cadastra em Equipe."
            }
            {...erroProps("therapistId")}
          />
        )}
      </Campo>

      <Campo id="na-tipo" rotulo="Tipo de sessão">
        <select
          id="na-tipo"
          className={CAMPO}
          value={f.tipo}
          onChange={(e) => mudar("tipo", e.target.value as TipoSessao)}
        >
          {(Object.keys(TIPO_SESSAO_ROTULO) as TipoSessao[]).map((t) => (
            <option key={t} value={t}>
              {TIPO_SESSAO_ROTULO[t]}
            </option>
          ))}
        </select>
      </Campo>
    </Secao>
  );

  const secaoOndeQuando = (
    <Secao titulo="Onde e quando" esconderTitulo={emPassos}>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-base font-medium text-gray-900">Onde</legend>
        <RadioGroup
          value={f.local}
          onValueChange={(v) => mudar("local", v as LocalSessao)}
          className="grid grid-cols-2 gap-2 sm:grid-cols-4"
        >
          {(Object.keys(LOCAL_ROTULO) as LocalSessao[]).map((l) => (
            <CartaoOpcao
              key={l}
              id={`na-local-${l}`}
              valor={l}
              marcado={f.local === l}
              rotulo={LOCAL_ROTULO[l]}
            />
          ))}
        </RadioGroup>
      </fieldset>

      {f.local === "clinica" ? (
        <Campo id={ID.roomId} rotulo="Sala" erro={erros.roomId}>
          {salasQ.isError ? (
            <ErroDeCarga oque="a lista de salas" onTentar={() => void salasQ.refetch()} />
          ) : (
            <select
              id={ID.roomId}
              className={CAMPO}
              value={f.roomId}
              onChange={(e) => mudar("roomId", e.target.value)}
              aria-busy={salasQ.isLoading || undefined}
              {...erroProps("roomId")}
            >
              <option value="">
                {salasQ.isLoading
                  ? "Carregando salas..."
                  : salas.length
                    ? "Escolher"
                    : "Nenhuma sala cadastrada"}
              </option>
              {salas.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
          {papel === "coordinator" && (
            <NovaSala clinicId={clinicId} onCriada={(id) => mudar("roomId", id)} />
          )}
        </Campo>
      ) : (
        (f.local === "domicilio" || f.local === "escola") && (
          <Campo id={ID.endereco} rotulo="Endereço" erro={erros.endereco}>
            <input
              id={ID.endereco}
              type="text"
              autoComplete="street-address"
              maxLength={ENDERECO_MAX}
              className={CAMPO}
              value={f.endereco}
              onChange={(e) => mudar("endereco", e.target.value)}
              {...erroProps("endereco")}
            />
          </Campo>
        )
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Campo id={ID.diaDaSemana} rotulo="Dia da semana" erro={erros.diaDaSemana}>
          <select
            id={ID.diaDaSemana}
            className={CAMPO}
            value={f.diaDaSemana}
            onChange={(e) => mudar("diaDaSemana", e.target.value)}
            {...erroProps("diaDaSemana")}
          >
            <option value="">Escolher</option>
            {[1, 2, 3, 4, 5, 6, 0].map((d) => (
              <option key={d} value={String(d)}>
                {DIAS_SEMANA_TITULO[d]}
              </option>
            ))}
          </select>
        </Campo>
        <Campo id={ID.horario} rotulo="Horário" erro={erros.horario}>
          <input
            id={ID.horario}
            type="time"
            className={CAMPO}
            value={f.horario}
            onChange={(e) => mudar("horario", e.target.value.slice(0, 5))}
            {...erroProps("horario")}
          />
        </Campo>
        <Campo id="na-duracao" rotulo="Duração">
          <select
            id="na-duracao"
            className={CAMPO}
            value={f.duracao}
            onChange={(e) => mudar("duracao", Number(e.target.value))}
          >
            {DURACOES_MIN.map((d) => (
              <option key={d} value={d}>
                {d} min
              </option>
            ))}
          </select>
        </Campo>
      </div>
    </Secao>
  );

  const secaoRepeticao = (
    <Secao titulo="Repetição e resumo" esconderTitulo={emPassos}>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-base font-medium text-gray-900">Repetir</legend>
        <RadioGroup
          value={f.repetir}
          onValueChange={(v) => mudar("repetir", v as "uma" | "semanal")}
          className="grid grid-cols-2 gap-2"
        >
          <CartaoOpcao
            id="na-repetir-uma"
            valor="uma"
            marcado={f.repetir === "uma"}
            rotulo="Só uma vez"
          />
          <CartaoOpcao
            id="na-repetir-semanal"
            valor="semanal"
            marcado={f.repetir === "semanal"}
            rotulo="Toda semana"
          />
        </RadioGroup>
      </fieldset>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Campo id={ID.aPartirDe} rotulo="A partir de" erro={erros.aPartirDe}>
          <input
            id={ID.aPartirDe}
            type="date"
            min={hoje}
            className={CAMPO}
            value={f.aPartirDe}
            onChange={(e) => mudar("aPartirDe", e.target.value)}
            {...erroProps("aPartirDe")}
          />
        </Campo>
        {f.repetir === "semanal" && (
          <Campo
            id={ID.semanas}
            rotulo={`Por quantas semanas (até ${SEMANAS_MAX})`}
            erro={erros.semanas}
          >
            <input
              id={ID.semanas}
              type="number"
              inputMode="numeric"
              min={1}
              max={SEMANAS_MAX}
              className={CAMPO}
              value={Number.isFinite(f.semanas) ? f.semanas : ""}
              onChange={(e) =>
                mudar("semanas", e.target.value === "" ? Number.NaN : Number(e.target.value))
              }
              {...erroProps("semanas")}
            />
          </Campo>
        )}
      </div>

      <div
        id="na-resumo"
        aria-live="polite"
        className="flex flex-col gap-1 rounded-lg px-4 py-3"
        style={{ background: "#EEF2FF", border: "1px solid #C7D2FE" }}
      >
        <p className="text-base font-medium text-gray-900">
          {resumo || "Escolha o dia, o horário e a data para ver o resumo."}
        </p>
        {/* encaixe D: saldo da senha da terapia escolhida */}
        {sugestao?.balances.map((b) => (
          <SaldoAutorizacao key={b.authorizationId} balance={b} variant="linha" today={hoje} />
        ))}
        {perguntaAoPlano && sugestaoQ.isError && (
          <p className="text-base text-gray-900">
            Não conseguimos conferir o plano agora. Dá para marcar assim mesmo: a cobertura fica
            como não verificada.
          </p>
        )}
        {pularEfetivo.length > 0 && (
          <p className="text-base text-gray-900">
            {pularEfetivo.length === 1 ? "Fica de fora" : "Ficam de fora"}:{" "}
            {listaDeDatas(pularEfetivo)}.{" "}
            <button
              type="button"
              className="inline-flex min-h-11 items-center font-semibold text-indigo-700 underline"
              onClick={() => setPular({ chave: "", datas: [] })}
            >
              Incluir todas de novo
            </button>
          </p>
        )}
      </div>

      {(mensagens.length > 0 || conflitoServidor) && (
        <div
          id="na-conflitos"
          tabIndex={-1}
          role="group"
          aria-label="Conflitos de horário"
          className="flex flex-col gap-2 rounded-lg px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
          style={{ background: "#FEF2F2", border: "1px solid #FCA5A5" }}
        >
          {conflitoServidor && (
            <div className="flex flex-col gap-2">
              <p className="text-base" style={COR_ERRO}>
                {conflitoServidor.texto} Nada foi marcado.
              </p>
              {conflitoServidor.conflito?.suggestion && (
                <button
                  type="button"
                  className={`${BOTAO_SECUNDARIO} w-fit`}
                  onClick={() => mudar("horario", conflitoServidor.conflito!.suggestion!.startTime)}
                >
                  Usar {horaCurta(conflitoServidor.conflito.suggestion.startTime)}
                </button>
              )}
            </div>
          )}
          {mensagens.map((m) => (
            <div key={m.texto} className="flex flex-col gap-2">
              <p className="text-base" style={COR_ERRO}>
                {m.texto}
              </p>
              {m.sugestaoHorario && (
                <button
                  type="button"
                  className={`${BOTAO_SECUNDARIO} w-fit`}
                  onClick={() => mudar("horario", m.sugestaoHorario as string)}
                >
                  Usar {horaCurta(m.sugestaoHorario)}
                </button>
              )}
            </div>
          ))}
          {mensagens.length > 0 && datasAtivas.length > 1 && livres > 0 && (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={BOTAO_SECUNDARIO}
                aria-expanded={verConflitos}
                aria-controls="na-lista-conflitos"
                onClick={() => setVerConflitos((v) => !v)}
              >
                Ver conflitos
              </button>
              <button
                type="button"
                className={BOTAO_SECUNDARIO}
                onClick={() => setPular({ chave, datas: [...pularEfetivo, ...datasConflito] })}
              >
                Marcar só as {livres} livres
              </button>
            </div>
          )}
          {verConflitos && mensagens.length > 0 && (
            <ul id="na-lista-conflitos" className="flex flex-col gap-1 text-base text-gray-900">
              {datasConflito.map((d) => (
                <li key={d}>
                  {diaEData(d)}: {descreverConflitos(conflitos.filter((c) => c.data === d))}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Secao>
  );

  // encaixe D: <AvisoCobertura/> com as saídas; a escolha vira o coverage do scheduleInput.
  const secaoCobertura = (
    <section aria-labelledby="na-cobertura-titulo" className="flex flex-col gap-4">
      <h3
        id="na-cobertura-titulo"
        tabIndex={-1}
        className="text-lg font-semibold text-gray-900 focus-visible:outline-none"
      >
        Plano de saúde
      </h3>
      {sugestao?.balances.map((b) => (
        <SaldoAutorizacao key={b.authorizationId} balance={b} variant="linha" today={hoje} />
      ))}
      {opcoesEscolher.length > 0 && (
        <Campo id="na-senha" rotulo="Mais de uma liberação vale para estas datas. Qual usar?">
          <select
            id="na-senha"
            className={CAMPO}
            value={senhaEscolhida}
            onChange={(e) => setSenhaEscolhida(e.target.value)}
          >
            <option value="">Escolher</option>
            {opcoesEscolher.map((o) => (
              <option key={o.authorizationId} value={o.authorizationId}>
                {specialtyLabel(o.specialty)}:{" "}
                {formatSaldo(o.sessionsRemaining, o.sessionsAuthorized)}, até{" "}
                {formatDateBR(o.validUntil)}
              </option>
            ))}
          </select>
        </Campo>
      )}
      {sugestao?.warning ? (
        <AvisoCobertura
          warning={sugestao.warning}
          options={outrasSenhas}
          guardians={responsaveisQ.data ?? []}
          busy={salvando}
          onConfirm={(escolha) => void aoContinuar(escolha)}
          onCancel={() => setFase("formulario")}
        />
      ) : null}
    </section>
  );

  // ─── Layout ───────────────────────────────────────────────────────────────
  const Titulo = variante === "drawer" ? DrawerTitle : DialogTitle;
  const Descricao = variante === "drawer" ? DrawerDescription : DialogDescription;
  const descricao =
    fase === "cobertura"
      ? "Antes de marcar"
      : emPassos
        ? `Passo ${passo} de 3`
        : "Preencha os campos e confira o resumo antes de marcar.";

  const erroGeralBloco = erroGeral && (
    <div
      id="na-erro-geral"
      role="alert"
      tabIndex={-1}
      className="rounded-lg px-4 py-3 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600"
      style={{ background: "#FEF2F2", border: "1px solid #FCA5A5", color: "#B91C1C" }}
    >
      {erroGeral}
    </div>
  );

  const botaoMarcar = (
    <button
      type="button"
      className={BOTAO_PRIMARIO}
      aria-disabled={salvando || undefined}
      onClick={() => void aoMarcar()}
    >
      {salvando ? "Verificando e marcando..." : "Marcar sessões"}
    </button>
  );

  let corpo: ReactNode;
  let rodape: ReactNode;
  if (fase === "cobertura") {
    corpo = secaoCobertura;
    // Com aviso, os botões são os do <AvisoCobertura/>; só a escolha de senha tem os daqui.
    rodape = sugestao?.warning ? (
      <button type="button" className={BOTAO_SECUNDARIO} onClick={() => setFase("formulario")}>
        Voltar ao formulário
      </button>
    ) : (
      <>
        <button type="button" className={BOTAO_SECUNDARIO} onClick={() => setFase("formulario")}>
          Voltar
        </button>
        <button
          type="button"
          className={BOTAO_PRIMARIO}
          aria-disabled={salvando || !senhaEscolhida || undefined}
          onClick={() => void aoContinuar(null)}
        >
          {salvando ? "Marcando..." : "Continuar"}
        </button>
      </>
    );
  } else if (emPassos) {
    corpo = passo === 1 ? secaoQuem : passo === 2 ? secaoOndeQuando : secaoRepeticao;
    rodape = (
      <>
        {passo > 1 ? (
          <button type="button" className={BOTAO_SECUNDARIO} onClick={voltarPasso}>
            Voltar
          </button>
        ) : (
          <button type="button" className={BOTAO_SECUNDARIO} onClick={() => onOpenChange(false)}>
            Fechar
          </button>
        )}
        {passo < 3 ? (
          <button type="button" className={BOTAO_PRIMARIO} onClick={avancar}>
            Próximo
          </button>
        ) : (
          botaoMarcar
        )}
      </>
    );
  } else {
    corpo = (
      <>
        {secaoQuem}
        {secaoOndeQuando}
        {secaoRepeticao}
      </>
    );
    rodape = (
      <>
        <button type="button" className={BOTAO_SECUNDARIO} onClick={() => onOpenChange(false)}>
          Fechar
        </button>
        {botaoMarcar}
      </>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-gray-200 px-5 pb-3 pt-4 pr-14">
        <Titulo className="text-xl font-bold text-gray-900">Novo agendamento</Titulo>
        <Descricao className="mt-1 text-base text-gray-700">{descricao}</Descricao>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-5 py-4">
        {corpo}
        {erroGeralBloco}
      </div>
      <div className="flex justify-end gap-2 border-t border-gray-200 bg-white px-5 py-3 [&>*]:flex-1 sm:[&>*]:flex-none">
        {rodape}
      </div>
    </div>
  );
}

function descreverConflitos(lista: Conflito[]): string {
  const tipos = new Set(lista.map((c) => c.tipo));
  const partes: string[] = [];
  if (tipos.has("profissional")) partes.push("profissional já tem sessão");
  if (tipos.has("sala")) partes.push("sala ocupada");
  if (tipos.has("crianca")) partes.push("a criança já tem sessão");
  return partes.join("; ");
}

// ─── Peças de formulário ────────────────────────────────────────────────────

/** esconderTitulo=true (passos do celular): o título da seção vira o título do passo. */
function Secao({
  titulo,
  esconderTitulo,
  children,
}: {
  titulo: string;
  esconderTitulo?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4">
      <h3
        className={
          esconderTitulo
            ? "text-lg font-semibold text-gray-900"
            : "text-base font-semibold text-gray-700"
        }
      >
        {titulo}
      </h3>
      {children}
    </section>
  );
}

function Campo({
  id,
  rotulo,
  erro,
  children,
}: {
  id: string;
  rotulo: string;
  erro?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label id={`${id}-rotulo`} htmlFor={id} className="text-base font-medium text-gray-900">
        {rotulo}
      </label>
      {children}
      {erro && (
        <p id={`${id}-erro`} className="text-sm font-medium" style={COR_ERRO}>
          {erro}
        </p>
      )}
    </div>
  );
}

function CartaoOpcao({
  id,
  valor,
  marcado,
  rotulo,
  apoio,
}: {
  id: string;
  valor: string;
  marcado: boolean;
  rotulo: string;
  apoio?: string;
}) {
  return (
    <label
      htmlFor={id}
      className={[
        "flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 text-base text-gray-900 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-indigo-600",
        marcado ? "border-indigo-600 bg-indigo-50" : "border-[#8A9199] bg-white",
      ].join(" ")}
    >
      <RadioGroupItem
        id={id}
        value={valor}
        className="mt-0.5 h-5 w-5 shrink-0"
        aria-describedby={apoio ? `${id}-apoio` : undefined}
      />
      <span className="flex flex-col gap-0.5">
        <span className="font-medium">{rotulo}</span>
        {apoio && (
          <span id={`${id}-apoio`} className="text-base text-gray-700">
            {apoio}
          </span>
        )}
      </span>
    </label>
  );
}

function Combobox<T>({
  id,
  itens,
  valor,
  chave,
  nome,
  apoio,
  onEscolher,
  carregando,
  vazio,
  ...aria
}: {
  id: string;
  itens: T[];
  valor: string;
  chave: (i: T) => string;
  nome: (i: T) => string;
  apoio?: (i: T) => string | null;
  onEscolher: (chave: string) => void;
  carregando: boolean;
  vazio: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}) {
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const selecionado = itens.find((i) => chave(i) === valor) ?? null;
  const filtrados = filtrarPorNome(itens, busca, nome);
  const listaId = `${id}-lista`;
  const ref = useRef<HTMLButtonElement>(null);
  return (
    <Popover
      open={aberto}
      onOpenChange={(v) => {
        setAberto(v);
        if (!v) setBusca("");
      }}
    >
      <PopoverTrigger asChild>
        <button
          ref={ref}
          id={id}
          type="button"
          role="combobox"
          aria-expanded={aberto}
          aria-controls={listaId}
          aria-labelledby={`${id}-rotulo ${id}`}
          aria-busy={carregando || undefined}
          className={`${CAMPO} flex items-center justify-between gap-2 text-left`}
          {...aria}
        >
          <span className={`truncate ${selecionado ? "text-gray-900" : "text-gray-700"}`}>
            {carregando ? "Carregando a lista..." : selecionado ? nome(selecionado) : "Escolher"}
          </span>
          <ChevronsUpDown className="h-4 w-4 shrink-0 text-gray-700" aria-hidden="true" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="p-0"
        align="start"
        style={{ width: "var(--radix-popover-trigger-width)" }}
      >
        <Command shouldFilter={false}>
          <CommandInput
            value={busca}
            onValueChange={setBusca}
            placeholder="Buscar pelo nome"
            aria-label="Buscar pelo nome"
            className="h-11 text-base"
          />
          <CommandList id={listaId}>
            <CommandEmpty className="px-3 py-4 text-base text-gray-900">
              {itens.length === 0 ? vazio : "Nenhum nome encontrado com essa busca."}
            </CommandEmpty>
            <CommandGroup>
              {filtrados.map((i) => {
                const k = chave(i);
                const extra = apoio?.(i);
                return (
                  <CommandItem
                    key={k}
                    value={k}
                    onSelect={() => {
                      onEscolher(k);
                      setAberto(false);
                      setBusca("");
                      ref.current?.focus();
                    }}
                    className="min-h-11 gap-2 text-base text-gray-900"
                  >
                    <Check
                      className={`h-4 w-4 shrink-0 ${k === valor ? "opacity-100" : "opacity-0"}`}
                      aria-hidden="true"
                    />
                    <span className="flex flex-col">
                      <span>{nome(i)}</span>
                      {extra && <span className="text-sm text-gray-700">{extra}</span>}
                    </span>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

// ─── Nova sala (só coordenação; cria sem sair, OPS:96) ──────────────────────

function NovaSala({
  clinicId,
  onCriada,
}: {
  clinicId: string;
  onCriada: (roomId: string) => void;
}) {
  const criar = useServerFn(createClinicRoomServer);
  const queryClient = useQueryClient();
  const [aberta, setAberta] = useState(false);
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [criando, setCriando] = useState(false);

  const salvar = async () => {
    if (!nome.trim()) {
      setErro("Escreva o nome da sala.");
      document.getElementById("na-nova-sala")?.focus();
      return;
    }
    setCriando(true);
    setErro(null);
    try {
      const res = await criar({
        data: { clinicId, name: nome.trim() },
        headers: await authHeaders(),
      });
      if (!res.ok) {
        setErro("Não conseguimos criar a sala. Tente de novo.");
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ["clinicRoomsFatia1", clinicId] });
      onCriada(res.roomId);
      setNome("");
      setAberta(false);
      toast.success("Sala criada.");
    } catch {
      setErro("Não conseguimos criar a sala. Tente de novo.");
    } finally {
      setCriando(false);
    }
  };

  if (!aberta) {
    return (
      <button
        type="button"
        className="inline-flex min-h-11 w-fit items-center text-base font-semibold text-indigo-700 underline"
        onClick={() => {
          setAberta(true);
          setTimeout(() => document.getElementById("na-nova-sala")?.focus(), 0);
        }}
      >
        + Nova sala
      </button>
    );
  }
  return (
    <div className="mt-2 flex flex-col gap-2 rounded-lg border border-[#8A9199] px-3 py-3">
      <label htmlFor="na-nova-sala" className="text-base font-medium text-gray-900">
        Nome da nova sala
      </label>
      <input
        id="na-nova-sala"
        type="text"
        className={CAMPO}
        value={nome}
        onChange={(e) => setNome(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            void salvar();
          }
        }}
        aria-invalid={erro ? true : undefined}
        aria-describedby={erro ? "na-nova-sala-erro" : undefined}
      />
      {erro && (
        <p id="na-nova-sala-erro" className="text-sm font-medium" style={COR_ERRO}>
          {erro}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={BOTAO_PRIMARIO}
          aria-disabled={criando || undefined}
          onClick={() => void salvar()}
        >
          {criando ? "Criando..." : "Criar sala"}
        </button>
        <button type="button" className={BOTAO_SECUNDARIO} onClick={() => setAberta(false)}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
