// ─── Novo agendamento: regras puras do formulário (doc 52, T8) ───────────────
// Sem React e sem rede, para testar em vitest. O componente NovoAgendamento.tsx
// reexporta o que for útil fora daqui.
//
// Salvar = scheduleSessionsServer (parte A, scheduleInput). A cobertura vem da
// parte D (suggestSessionCoverageServer): cada data recebe uma "pick"; o aviso
// <AvisoCobertura/> decide o que fazer com as sem cobertura. O plano de criação
// abaixo transforma isso em chamadas ao servidor.

import { addDaysISO } from "@/lib/date";
import type { AuthorizationOption, AuthorizationPick } from "@/types/clinic-financial";
import type { PayerType, ScheduleInput, SlotConflict, Specialty } from "@/types/fatia1";
import {
  diaDaSemanaISO,
  diaEData,
  horaCurta,
  normalizar,
  SEMANAS_MAX,
  SEMANAS_MIN,
  type PedidoAgendamento,
  type Sala,
} from "./agendamento";
import type { Especialidade, LocalSessao, TipoSessao } from "./glossario";
import type { DecisaoDeCobertura, EscolhaDeCobertura } from "./presenca";

export type FormularioAgendamento = {
  patientId: string;
  especialidade: Especialidade | "";
  therapistId: string;
  local: LocalSessao;
  roomId: string;
  endereco: string;
  diaDaSemana: string; // "0".."6" ou "" (sem escolha)
  horario: string; // HH:MM ou ""
  duracao: number;
  repetir: "uma" | "semanal";
  aPartirDe: string; // YYYY-MM-DD
  semanas: number;
  tipo: TipoSessao;
};

export function formularioInicial(hoje: string, patientId = ""): FormularioAgendamento {
  return {
    patientId,
    especialidade: "",
    therapistId: "",
    local: "clinica",
    roomId: "",
    endereco: "",
    diaDaSemana: "",
    horario: "",
    duracao: 50,
    repetir: "semanal",
    aPartirDe: hoje,
    semanas: 8,
    tipo: "terapeutica",
  };
}

export type CampoAgendamento =
  | "patientId"
  | "especialidade"
  | "therapistId"
  | "roomId"
  | "endereco"
  | "diaDaSemana"
  | "horario"
  | "aPartirDe"
  | "semanas";

/** Ordem visual dos campos (o foco vai para o primeiro com erro). */
export const ORDEM_DOS_CAMPOS: readonly CampoAgendamento[] = [
  "patientId",
  "especialidade",
  "therapistId",
  "roomId",
  "endereco",
  "diaDaSemana",
  "horario",
  "aPartirDe",
  "semanas",
];

/** Passos do Drawer no celular: 1) quem e o quê; 2) onde e quando; 3) repetição e resumo. */
export const CAMPOS_DO_PASSO: Record<1 | 2 | 3, readonly CampoAgendamento[]> = {
  1: ["patientId", "especialidade", "therapistId"],
  2: ["roomId", "endereco", "diaDaSemana", "horario"],
  3: ["aPartirDe", "semanas"],
};

export type ErrosDoFormulario = Partial<Record<CampoAgendamento, string>>;

/** Endereço vai em locationNote (até 200 caracteres no contrato). */
export const ENDERECO_MAX = 200;

export function validarFormulario(f: FormularioAgendamento, hoje: string): ErrosDoFormulario {
  const e: ErrosDoFormulario = {};
  if (!f.patientId) e.patientId = "Escolha a criança na lista.";
  if (!f.especialidade) e.especialidade = "Escolha a especialidade.";
  if (!f.therapistId) e.therapistId = "Escolha na lista quem vai atender.";
  if (f.local === "clinica" && !f.roomId) e.roomId = "Escolha a sala.";
  if ((f.local === "domicilio" || f.local === "escola") && !f.endereco.trim())
    e.endereco = "Escreva o endereço.";
  else if (f.endereco.trim().length > ENDERECO_MAX)
    e.endereco = `Escreva o endereço em até ${ENDERECO_MAX} caracteres.`;
  if (f.diaDaSemana === "") e.diaDaSemana = "Escolha o dia da semana.";
  if (!/^\d{2}:\d{2}$/.test(f.horario)) e.horario = "Escolha o horário.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(f.aPartirDe) || f.aPartirDe < hoje)
    e.aPartirDe = "Escolha uma data de hoje em diante.";
  if (
    f.repetir === "semanal" &&
    (!Number.isInteger(f.semanas) || f.semanas < SEMANAS_MIN || f.semanas > SEMANAS_MAX)
  ) {
    e.semanas = `Escolha de ${SEMANAS_MIN} a ${SEMANAS_MAX} semanas.`;
  }
  return e;
}

export function errosDoPasso(erros: ErrosDoFormulario, passo: 1 | 2 | 3): ErrosDoFormulario {
  const out: ErrosDoFormulario = {};
  for (const c of CAMPOS_DO_PASSO[passo]) if (erros[c]) out[c] = erros[c];
  return out;
}

export function primeiroCampoComErro(erros: ErrosDoFormulario): CampoAgendamento | null {
  return ORDEM_DOS_CAMPOS.find((c) => !!erros[c]) ?? null;
}

/** Busca sem acento e sem diferença de maiúscula (seção 2.1). */
export function filtrarPorNome<T>(itens: T[], busca: string, nome: (i: T) => string): T[] {
  const b = normalizar(busca);
  if (!b) return itens;
  return itens.filter((i) => normalizar(nome(i)).includes(b));
}

/** Papéis que atendem e podem aparecer em "Profissional" (os mesmos que o servidor aceita). */
export const PAPEIS_QUE_ATENDEM = ["therapist", "at", "supervisor", "coordinator"] as const;

/** Pedido para as regras puras de agendamento.ts, a partir do formulário. */
export function pedidoDoFormulario(
  f: FormularioAgendamento,
  nomes: { crianca: string; profissional: string; sala: string | null },
): PedidoAgendamento {
  return {
    patientId: f.patientId || null,
    patientName: nomes.crianca,
    therapistId: f.therapistId,
    therapistName: nomes.profissional,
    local: f.local,
    roomId: f.local === "clinica" ? f.roomId || null : null,
    roomName: f.local === "clinica" ? nomes.sala : null,
    diaDaSemana: Number(f.diaDaSemana),
    horario: f.horario,
    duracao: f.duracao,
    repetir: f.repetir,
    aPartirDe: f.aPartirDe,
    semanas: f.repetir === "uma" ? 1 : f.semanas,
  };
}

/** O formulário tem o mínimo para gerar datas e o resumo? */
export function temDataEHora(f: FormularioAgendamento): boolean {
  return (
    f.diaDaSemana !== "" &&
    /^\d{2}:\d{2}$/.test(f.horario) &&
    /^\d{4}-\d{2}-\d{2}$/.test(f.aPartirDe)
  );
}

/** Dias corridos de inicio a fim, contando os dois (mínimo 1). */
export function diasNoIntervalo(inicio: string, fim: string): number {
  const [y1, m1, d1] = inicio.split("-").map(Number);
  const [y2, m2, d2] = fim.split("-").map(Number);
  return Math.max(
    1,
    Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000) + 1,
  );
}

// ─── Cobertura (parte D) e plano de criação ─────────────────────────────────

/** Forma de pagamento que passa pelo plano: só estas perguntam a D. */
export function usaPlano(payerType: PayerType | null | undefined): boolean {
  return payerType === "convenio" || payerType === "liminar" || payerType === "misto";
}

export type ResultadoDaData = { date: string; pick: AuthorizationPick };

/** Senhas das datas com mais de uma senha válida: a recepção escolhe qual usar. */
export function opcoesParaEscolher(
  results: ResultadoDaData[] | null | undefined,
): AuthorizationOption[] {
  const out = new Map<string, AuthorizationOption>();
  for (const r of results ?? [])
    if (r.pick.kind === "escolher") for (const o of r.pick.options) out.set(o.authorizationId, o);
  return [...out.values()];
}

type CoberturaDoAgendamento = ScheduleInput["coverage"];

/** O que fazer com a sessão depois de criada (parte D). */
export type DepoisDeCriar = DecisaoDeCobertura | null;

export type ItemDoPlano = {
  data: string;
  cobertura: CoberturaDoAgendamento;
  depois: DepoisDeCriar;
};

/**
 * Plano de criação por data:
 *  - coberta: cria com "auto" e liga à senha sugerida por D;
 *  - escolher: liga à senha escolhida pela recepção;
 *  - sem cobertura: conforme a saída do <AvisoCobertura/>:
 *      aguardando -> "auto" + decide pendente_autorizacao;
 *      só as cobertas -> não cria;
 *      outra autorização -> "auto" + liga à escolhida;
 *      sem cobertura -> coverage sem_cobertura com o motivo (servidor audita);
 *      particular -> coverage particular com responsável financeiro, canal,
 *        motivo e hora do aceite (contrato D2); senão "auto" + aguardando.
 *  - sem resposta de D (não usa plano ou falhou): "auto" (servidor marca não verificada).
 */
export function planoDeCriacao(
  datas: string[],
  results: ResultadoDaData[] | null,
  escolha: EscolhaDeCobertura | null,
  senhaEscolhida: string | null,
  responsaveis: { id: string }[] = [],
): ItemDoPlano[] {
  const auto: CoberturaDoAgendamento = { status: "auto" };
  const porData = new Map((results ?? []).map((r) => [r.date, r.pick]));
  const out: ItemDoPlano[] = [];
  for (const data of [...datas].sort()) {
    const pick = porData.get(data);
    if (!pick) {
      out.push({ data, cobertura: auto, depois: null });
      continue;
    }
    if (pick.kind === "coberta") {
      out.push({
        data,
        cobertura: auto,
        depois: { tipo: "ligar", authorizationId: pick.authorizationId },
      });
      continue;
    }
    if (pick.kind === "escolher") {
      out.push({
        data,
        cobertura: auto,
        depois: senhaEscolhida ? { tipo: "ligar", authorizationId: senhaEscolhida } : null,
      });
      continue;
    }
    // Sem cobertura (V05 sem autorização, V06 fora da validade, V07 acima do autorizado).
    if (!escolha || escolha.choice === "pendente_autorizacao") {
      out.push({
        data,
        cobertura: auto,
        depois: {
          tipo: "decidir",
          choice: "pendente_autorizacao",
          reason:
            escolha?.choice === "pendente_autorizacao" ? escolha.note || undefined : undefined,
        },
      });
    } else if (escolha.choice === "so_cobertas") {
      continue;
    } else if (escolha.choice === "outra_autorizacao") {
      out.push({
        data,
        cobertura: auto,
        depois: { tipo: "ligar", authorizationId: escolha.authorizationId },
      });
    } else if (escolha.choice === "sem_cobertura") {
      out.push({
        data,
        cobertura: { status: "sem_cobertura", reason: escolha.reason },
        depois: null,
      });
    } else if (responsaveis.some((g) => g.id === escolha.guardianId)) {
      // D2: o aceite vai junto da criação (record_private_session_agreement).
      out.push({
        data,
        cobertura: {
          status: "particular",
          agreedGuardianId: escolha.guardianId,
          channel: escolha.channel,
          reason: escolha.reason,
          agreedAt: escolha.agreedAt,
        },
        depois: null,
      });
    } else {
      // Responsável fora da lista de financeiros: o servidor recusaria o aceite.
      // Cria como "auto" e deixa aguardando a decisão em Convênios.
      out.push({
        data,
        cobertura: auto,
        depois: { tipo: "decidir", choice: "pendente_autorizacao" },
      });
    }
  }
  return out;
}

export type BlocoDeCriacao = {
  inicio: string;
  fim: string;
  datas: string[];
  cobertura: CoberturaDoAgendamento;
  itens: ItemDoPlano[];
};

const chaveDaCobertura = (c: CoberturaDoAgendamento) => JSON.stringify(c);

/**
 * scheduleSessionsServer cria semanas seguidas a partir de startsOn. Para
 * respeitar datas puladas ("Marcar só as 5 livres", "só as cobertas") e a
 * cobertura de cada data, o plano vira blocos de semanas seguidas com a mesma
 * cobertura; cada bloco é uma chamada.
 */
export function blocosDeCriacao(plano: ItemDoPlano[]): BlocoDeCriacao[] {
  const ordenado = [...plano].sort((a, b) => a.data.localeCompare(b.data));
  const blocos: BlocoDeCriacao[] = [];
  for (const item of ordenado) {
    const ultimo = blocos[blocos.length - 1];
    if (
      ultimo &&
      chaveDaCobertura(ultimo.cobertura) === chaveDaCobertura(item.cobertura) &&
      addDaysISO(ultimo.fim, 7) === item.data
    ) {
      ultimo.fim = item.data;
      ultimo.datas.push(item.data);
      ultimo.itens.push(item);
    } else {
      blocos.push({
        inicio: item.data,
        fim: item.data,
        datas: [item.data],
        cobertura: item.cobertura,
        itens: [item],
      });
    }
  }
  return blocos;
}

/** 1 = segunda ... 7 = domingo (scheduleInput.weekdays). */
export function diaIsoDaData(data: string): number {
  const d = diaDaSemanaISO(data);
  return d === 0 ? 7 : d;
}

/** Entrada de scheduleSessionsServer para um bloco. */
export function entradaDoBloco(
  clinicId: string,
  f: FormularioAgendamento,
  bloco: BlocoDeCriacao,
): ScheduleInput {
  const semanal = f.repetir === "semanal";
  return {
    clinicId,
    patientId: f.patientId,
    therapistUserId: f.therapistId,
    specialty: f.especialidade as Specialty,
    location: f.local,
    roomId: f.local === "clinica" ? f.roomId || null : null,
    locationNote:
      f.local === "domicilio" || f.local === "escola" ? f.endereco.trim() || null : null,
    sessionType: f.tipo,
    durationMinutes: f.duracao,
    startsOn: bloco.inicio,
    startTime: f.horario,
    weekdays: semanal ? [diaIsoDaData(bloco.inicio)] : [],
    weeks: semanal ? bloco.datas.length : 1,
    coverage: bloco.cobertura,
  };
}

export function textoDeSucesso(n: number): string {
  return n === 1 ? "1 sessão marcada." : `${n} sessões marcadas.`;
}

export const ERRO_AO_SALVAR =
  "Não conseguimos salvar. Nada se perdeu do que você escreveu. Tente de novo.";
export const ERRO_CONFLITO =
  "Não conseguimos verificar conflitos agora. Nada foi marcado. Tente de novo.";

/** Erro do servidor em texto legível: a `message` do Result (PT-BR) ou o texto padrão. */
export function textoDoErroAoSalvar(
  res: { error?: string; message?: string } | string | null | undefined,
): string {
  if (!res || typeof res === "string") return ERRO_AO_SALVAR;
  if (res.error === "sem_acesso")
    return "Seu acesso não permite marcar sessões nesta clínica. Fale com a coordenação da clínica.";
  if (res.error === "erro_interno" || !res.message) return ERRO_AO_SALVAR;
  return res.message;
}

const QUEM_CONFLITA: Record<SlotConflict["kind"], string> = {
  terapeuta: "O profissional já tem sessão",
  sala: "A sala já está ocupada",
  crianca: "A criança já tem outra sessão",
};

/** Conflito devolvido pelo servidor (conflito_horario) em texto, com o próximo horário livre. */
export function textoDoConflito(c: SlotConflict): string {
  const base = `${QUEM_CONFLITA[c.kind]} na ${diaEData(c.date)}, às ${horaCurta(c.startTime)}.`;
  return c.suggestion
    ? `${base} Próximo horário livre: ${horaCurta(c.suggestion.startTime)}.`
    : `${base} Não há horário livre até as 20h nesse dia.`;
}

/** Salas ativas, em ordem de nome. */
export function salasAtivas(salas: Sala[]): Sala[] {
  return salas
    .filter((s) => s.active !== false)
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}
