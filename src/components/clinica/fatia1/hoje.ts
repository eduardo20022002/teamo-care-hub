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

/** Saudação pela hora de São Paulo: "Bom dia" (até 11h59), "Boa tarde" (até 17h59), "Boa noite". */
export function saudacaoDaHora(agora: string): string {
  const h = Number(agora.slice(0, 2));
  return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
}

/**
 * "Bom dia, Coordenação QA." com o nome do perfil (profiles.full_name).
 * Sem nome: "Bom dia." Nunca usa o e-mail (REVISAO-DESIGN item 5).
 */
export function saudacao(nomeDoPerfil: string | null | undefined, agora: string): string {
  const nome = (nomeDoPerfil ?? "").trim();
  const base = saudacaoDaHora(agora);
  // Nome que parece e-mail ou começo de e-mail ("qa-coordenacao") não vira saudação.
  if (!nome || nome.includes("@")) return `${base}.`;
  return `${base}, ${nome}.`;
}

const MESES = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
] as const;
const DIAS_EXTENSO = [
  "domingo",
  "segunda-feira",
  "terça-feira",
  "quarta-feira",
  "quinta-feira",
  "sexta-feira",
  "sábado",
] as const;

/** "Sexta-feira, 27 de novembro de 2026" (só a primeira letra maiúscula). */
export function dataPorExtenso(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const texto = `${DIAS_EXTENSO[diaDaSemanaISO(iso)]}, ${d} de ${MESES[m - 1]} de ${y}`;
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

/** "1 realizada · 0 faltas" (singular e plural certos). */
export function resumoDoDia(
  sessoes: { session_date: string; status: string }[],
  dia: string,
): string {
  let realizadas = 0;
  let faltas = 0;
  for (const s of sessoes) {
    if (s.session_date !== dia) continue;
    if (s.status === "realizada") realizadas++;
    if (s.status === "falta_justificada" || s.status === "falta_nao_justificada") faltas++;
  }
  return `${realizadas} ${realizadas === 1 ? "realizada" : "realizadas"} · ${faltas} ${faltas === 1 ? "falta" : "faltas"}`;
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
