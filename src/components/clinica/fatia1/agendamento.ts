// ─── Novo agendamento: regras puras (doc 52, T8; DX-04 e DX-05) ──────────────
// Sem React e sem rede: tudo aqui é testável em vitest. A verificação de
// conflito também precisa existir no servidor (parte A); esta é a checagem
// que dá a resposta imediata na tela e monta os textos.

import { addDaysISO } from "@/lib/date";
import {
  DIAS_SEMANA,
  ESPECIALIDADE_ROTULO,
  type Especialidade,
  DIAS_SEMANA_PLURAL,
  STATUS_CANCELADOS,
  type LocalSessao,
  type StatusSessao,
} from "./glossario";

export type SessaoExistente = {
  id: string;
  session_date: string; // YYYY-MM-DD
  start_time: string; // HH:MM ou HH:MM:SS
  duration_minutes: number;
  therapist_user_id: string;
  room_id: string | null;
  patient_id?: string | null;
  patient_name: string;
  status: StatusSessao | string;
  /** Especialidade da sessão existente (coluna nova da parte A), para o texto de conflito da criança. */
  especialidade?: string | null;
};

export type Sala = { id: string; name: string; active?: boolean };

export type PedidoAgendamento = {
  patientId: string | null;
  patientName: string;
  therapistId: string;
  therapistName: string;
  local: LocalSessao;
  roomId: string | null;
  roomName: string | null;
  diaDaSemana: number; // 0 = domingo
  horario: string; // HH:MM
  duracao: number; // minutos
  repetir: "uma" | "semanal";
  aPartirDe: string; // YYYY-MM-DD
  semanas: number; // 1 a 12 (com "semanal")
  ateData?: string | null; // alternativa a "semanas"
};

// ─── Horas e datas ──────────────────────────────────────────────────────────

export function paraMinutos(hhmm: string): number {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + (m || 0);
}

export function deMinutos(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** "09:00" -> "9h"; "09:50" -> "9h50". */
export function horaCurta(hhmm: string): string {
  const total = paraMinutos(hhmm);
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, "0")}`;
}

/** "2026-12-04" -> "04/12". */
export function dataCurta(iso: string): string {
  const [, m, d] = iso.split("-");
  return `${d}/${m}`;
}

/** Dia da semana (0-6) de uma data civil, sem depender do fuso da máquina. */
export function diaDaSemanaISO(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** "sexta, 04/12". */
export function diaEData(iso: string): string {
  return `${DIAS_SEMANA[diaDaSemanaISO(iso)]}, ${dataCurta(iso)}`;
}

export const SEMANAS_MIN = 1;
/** O contrato da parte A (scheduleInput.weeks) aceita de 1 a 12 semanas. */
export const SEMANAS_MAX = 12;

/** Datas das sessões do pedido, no fuso de São Paulo (datas civis). */
export function gerarDatas(
  p: Pick<PedidoAgendamento, "diaDaSemana" | "aPartirDe" | "repetir" | "semanas" | "ateData">,
): string[] {
  const atraso = (p.diaDaSemana - diaDaSemanaISO(p.aPartirDe) + 7) % 7;
  const primeira = addDaysISO(p.aPartirDe, atraso);
  if (p.repetir === "uma") return [primeira];
  const datas: string[] = [];
  if (p.ateData) {
    for (let d = primeira; d <= p.ateData && datas.length < SEMANAS_MAX; d = addDaysISO(d, 7))
      datas.push(d);
    return datas;
  }
  const n = Math.min(SEMANAS_MAX, Math.max(SEMANAS_MIN, Math.floor(p.semanas || 0)));
  for (let i = 0; i < n; i++) datas.push(addDaysISO(primeira, 7 * i));
  return datas;
}

// ─── Conflitos (DX-04) ──────────────────────────────────────────────────────

export type TipoConflito = "profissional" | "sala" | "crianca";

export type Conflito = { data: string; tipo: TipoConflito; sessaoId: string };

function sobrepoe(inicioA: number, durA: number, inicioB: number, durB: number): boolean {
  return inicioA < inicioB + durB && inicioB < inicioA + durA;
}

function ativa(s: SessaoExistente): boolean {
  return !STATUS_CANCELADOS.includes(s.status as StatusSessao);
}

function mesmaCrianca(
  p: Pick<PedidoAgendamento, "patientId" | "patientName">,
  s: SessaoExistente,
): boolean {
  if (p.patientId && s.patient_id) return p.patientId === s.patient_id;
  // Sessões antigas não têm patient_id: compara pelo nome, sem acento e sem maiúscula.
  return (
    normalizar(p.patientName) !== "" && normalizar(p.patientName) === normalizar(s.patient_name)
  );
}

export function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

export function encontrarConflitos(
  p: PedidoAgendamento,
  datas: string[],
  existentes: SessaoExistente[],
): Conflito[] {
  const inicio = paraMinutos(p.horario);
  const conflitos: Conflito[] = [];
  for (const data of datas) {
    for (const s of existentes) {
      if (s.session_date !== data || !ativa(s)) continue;
      if (!sobrepoe(inicio, p.duracao, paraMinutos(s.start_time), s.duration_minutes)) continue;
      if (s.therapist_user_id === p.therapistId)
        conflitos.push({ data, tipo: "profissional", sessaoId: s.id });
      if (p.local === "clinica" && p.roomId && s.room_id === p.roomId)
        conflitos.push({ data, tipo: "sala", sessaoId: s.id });
      if (mesmaCrianca(p, s)) conflitos.push({ data, tipo: "crianca", sessaoId: s.id });
    }
  }
  return conflitos;
}

/** Datas com qualquer conflito, em ordem e sem repetição. */
export function datasComConflito(conflitos: Conflito[]): string[] {
  return [...new Set(conflitos.map((c) => c.data))].sort();
}

/** Próximo horário livre do profissional no mesmo dia (de 30 em 30 min, até 20h). */
export function proximoHorarioLivre(
  therapistId: string,
  data: string,
  aPartirDe: string,
  duracao: number,
  existentes: SessaoExistente[],
  fimDoDia = "20:00",
): string | null {
  const ocupadas = existentes.filter(
    (s) => s.session_date === data && ativa(s) && s.therapist_user_id === therapistId,
  );
  for (let t = paraMinutos(aPartirDe) + 30; t + duracao <= paraMinutos(fimDoDia); t += 30) {
    if (!ocupadas.some((s) => sobrepoe(t, duracao, paraMinutos(s.start_time), s.duration_minutes)))
      return deMinutos(t);
  }
  return null;
}

/** Salas livres nesse dia e horário. */
export function salasLivres(
  salas: Sala[],
  data: string,
  horario: string,
  duracao: number,
  existentes: SessaoExistente[],
  excetoSalaId?: string | null,
): Sala[] {
  const inicio = paraMinutos(horario);
  return salas.filter(
    (sala) =>
      sala.id !== excetoSalaId &&
      sala.active !== false &&
      !existentes.some(
        (s) =>
          s.session_date === data &&
          ativa(s) &&
          s.room_id === sala.id &&
          sobrepoe(inicio, duracao, paraMinutos(s.start_time), s.duration_minutes),
      ),
  );
}

export type MensagemConflito = { texto: string; sugestaoHorario?: string };

/**
 * Textos do doc 52 (T8). Nunca mostram o nome de outra criança no conflito
 * de profissional ou de sala.
 */
export function mensagensDeConflito(
  p: PedidoAgendamento,
  datas: string[],
  conflitos: Conflito[],
  existentes: SessaoExistente[],
  salas: Sala[],
): MensagemConflito[] {
  if (conflitos.length === 0) return [];
  const comConflito = datasComConflito(conflitos);
  const msgs: MensagemConflito[] = [];
  if (datas.length > 1 && comConflito.length < datas.length) {
    msgs.push({
      texto: `${comConflito.length} das ${datas.length} sessões têm conflito (${listaDeDatas(comConflito)}).`,
    });
  }
  const primeira = comConflito[0];
  const dodia = conflitos.filter((c) => c.data === primeira);
  const quando = `${diaEData(primeira)}, às ${horaCurta(p.horario)}`;
  if (dodia.some((c) => c.tipo === "profissional")) {
    const livre = proximoHorarioLivre(p.therapistId, primeira, p.horario, p.duracao, existentes);
    const dia = DIAS_SEMANA[diaDaSemanaISO(primeira)];
    msgs.push({
      texto:
        `${p.therapistName} já tem sessão na ${quando}.` +
        (livre
          ? ` Próximo horário livre de ${p.therapistName} na ${dia}: ${horaCurta(livre)}.`
          : ""),
      sugestaoHorario: livre ?? undefined,
    });
  }
  if (dodia.some((c) => c.tipo === "sala")) {
    const livres = salasLivres(salas, primeira, p.horario, p.duracao, existentes, p.roomId);
    msgs.push({
      texto:
        `A ${p.roomName ?? "sala"} está ocupada na ${quando}.` +
        (livres.length
          ? ` Livres nesse horário: ${livres.map((s) => s.name).join(", ")}.`
          : " Nenhuma outra sala livre nesse horário."),
    });
  }
  const daCrianca = dodia.find((c) => c.tipo === "crianca");
  if (daCrianca) {
    // Mesma criança: pode citar a especialidade da outra sessão (doc 52: "já tem TO às 9h").
    const outra = existentes.find((s) => s.id === daCrianca.sessaoId);
    const esp = outra?.especialidade
      ? (ESPECIALIDADE_ROTULO[outra.especialidade as Especialidade] ?? null)
      : null;
    msgs.push({
      texto: `${p.patientName} já tem ${esp ?? "sessão"} às ${horaCurta(outra?.start_time ?? p.horario)} na ${diaEData(primeira)}. Escolha outro horário.`,
    });
  }
  return msgs;
}

export function listaDeDatas(datas: string[]): string {
  const curtas = datas.map(dataCurta);
  if (curtas.length <= 1) return curtas.join("");
  return `${curtas.slice(0, -1).join(", ")} e ${curtas[curtas.length - 1]}`;
}

// ─── Resumo vivo ────────────────────────────────────────────────────────────

export function resumoDoAgendamento(p: PedidoAgendamento, datas: string[]): string {
  if (datas.length === 0) return "";
  const inicio = horaCurta(p.horario);
  const fim = horaCurta(deMinutos(paraMinutos(p.horario) + p.duracao));
  const onde =
    p.local === "clinica"
      ? p.roomName
        ? `, na ${p.roomName}`
        : ""
      : p.local === "domicilio"
        ? ", no domicílio"
        : p.local === "escola"
          ? ", na escola"
          : ", online";
  const com = p.therapistName ? `, com ${p.therapistName}` : "";
  if (datas.length === 1) {
    return `Vamos marcar 1 sessão: ${diaEData(datas[0])}, ${inicio} às ${fim}${com}${onde}.`;
  }
  const dia = DIAS_SEMANA_PLURAL[diaDaSemanaISO(datas[0])];
  return `Vamos marcar ${datas.length} sessões: ${dia}, ${inicio} às ${fim}, de ${dataCurta(datas[0])} a ${dataCurta(datas[datas.length - 1])}${com}${onde}.`;
}

// Cobertura do plano (DX-05): quem calcula é a parte D
// (suggestSessionCoverageServer); o plano de criação está em novoAgendamentoRegras.ts.
