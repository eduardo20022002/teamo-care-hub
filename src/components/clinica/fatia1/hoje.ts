// ─── "Hoje" da clínica: contas puras (doc 52, T1) ────────────────────────────

import { isoDateInTimeZone, APP_TIME_ZONE } from "@/lib/date";
import { DIAS_SEMANA } from "./glossario";
import { dataCurta, diaDaSemanaISO } from "./agendamento";

type SessaoContavel = {
  session_date: string;
  start_time: string;
  status: string;
  coverage_status?: string;
  family_confirmation?: string;
};

/** "HH:MM" agora, no fuso de São Paulo. */
export function agoraHHMM(agora: Date = new Date()): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: APP_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(agora);
}

export function hojeISO(agora: Date = new Date()): string {
  return isoDateInTimeZone(agora);
}

/** "Hoje, sexta, 27/11". */
export function tituloDoHoje(hoje: string): string {
  return `Hoje, ${DIAS_SEMANA[diaDaSemanaISO(hoje)]}, ${dataCurta(hoje)}`;
}

export type Contagens = {
  semConfirmacao: number;
  presencaAMarcar: number;
  aguardandoPlano: number;
};

/**
 * - Sem confirmação: sessões de hoje ainda agendadas sem confirmação da família.
 * - Presença a marcar: agendadas que já começaram (hoje) ou de dias anteriores.
 * - Aguardando liberação do plano: agendadas de hoje em diante sem cobertura.
 */
export function contarHoje(sessoes: SessaoContavel[], hoje: string, agora: string): Contagens {
  let semConfirmacao = 0;
  let presencaAMarcar = 0;
  let aguardandoPlano = 0;
  for (const s of sessoes) {
    if (s.status !== "agendada") continue;
    if (s.session_date === hoje && (s.family_confirmation ?? "pendente") === "pendente")
      semConfirmacao++;
    if (s.session_date < hoje || (s.session_date === hoje && s.start_time.slice(0, 5) <= agora))
      presencaAMarcar++;
    if (
      s.session_date >= hoje &&
      (s.coverage_status === "sem_cobertura" || s.coverage_status === "pendente_autorizacao")
    )
      aguardandoPlano++;
  }
  return { semConfirmacao, presencaAMarcar, aguardandoPlano };
}

export function sessoesDoDia<
  T extends { session_date: string; start_time: string; status: string },
>(sessoes: T[], dia: string): T[] {
  return sessoes
    .filter(
      (s) =>
        s.session_date === dia &&
        s.status !== "cancelada_clinica" &&
        s.status !== "cancelada_terapeuta",
    )
    .sort((a, b) => a.start_time.localeCompare(b.start_time));
}

/** "Sem confirmação: 3 sessões" (nome completo para o leitor de tela). */
export function nomeDaContagem(
  rotulo: string,
  n: number,
  unidade: [string, string] = ["sessão", "sessões"],
): string {
  return `${rotulo}: ${n} ${n === 1 ? unidade[0] : unidade[1]}`;
}
