// ─── Agenda da clínica: regras puras de visão (doc 52, T7) ──────────────────

import { addDaysISO } from "@/lib/date";
import { deMinutos, diaDaSemanaISO, horaCurta, paraMinutos, type Sala } from "./agendamento";

export const FILTROS_AGENDA = ["sem_confirmacao", "presenca", "aguardando_plano"] as const;
export type FiltroAgenda = (typeof FILTROS_AGENDA)[number];

export const FILTRO_ROTULO: Record<FiltroAgenda, string> = {
  sem_confirmacao: "Sem confirmação",
  presenca: "Presença a marcar",
  aguardando_plano: "Aguardando liberação do plano",
};

type SessaoFiltravel = {
  session_date: string;
  start_time: string;
  status: string;
  coverage_status?: string;
  family_confirmation?: string;
};

/**
 * Mesmas regras das contagens do Hoje (hoje.ts), aplicadas à semana na tela:
 * - sem_confirmacao: agendadas de hoje em diante sem confirmação da família;
 * - presenca: agendadas que já começaram (hoje) ou de dias anteriores;
 * - aguardando_plano: agendadas de hoje em diante sem cobertura do plano.
 */
export function filtrarSessoesDaAgenda<T extends SessaoFiltravel>(
  sessoes: T[],
  filtro: FiltroAgenda | undefined,
  hoje: string,
  agora: string,
): T[] {
  if (!filtro) return sessoes;
  return sessoes.filter((s) => {
    if (s.status !== "agendada") return false;
    if (filtro === "sem_confirmacao")
      return s.session_date >= hoje && (s.family_confirmation ?? "pendente") === "pendente";
    if (filtro === "presenca")
      return (
        s.session_date < hoje || (s.session_date === hoje && s.start_time.slice(0, 5) <= agora)
      );
    return (
      s.session_date >= hoje &&
      (s.coverage_status === "sem_cobertura" || s.coverage_status === "pendente_autorizacao")
    );
  });
}

/** Segunda-feira da semana de uma data civil. */
export function segundaDaSemana(iso: string): string {
  return addDaysISO(iso, -((diaDaSemanaISO(iso) + 6) % 7));
}

/** Segunda a sábado; domingo entra quando tiver sessão. */
export function diasDaSemana(segunda: string, comDomingo: boolean): string[] {
  return Array.from({ length: comDomingo ? 7 : 6 }, (_, i) => addDaysISO(segunda, i));
}

/** "9h às 9h50". */
export function faixaDeHorario(inicio: string, duracao: number): string {
  return `${horaCurta(inicio)} às ${horaCurta(deMinutos(paraMinutos(inicio) + duracao))}`;
}

type SessaoAgrupavel = {
  id: string;
  start_time: string;
  therapist_user_id: string;
  room_id: string | null;
  location?: string;
};

export type ColunaDaAgenda<T> = { id: string; titulo: string; sessoes: T[] };

export const COLUNA_FORA_DA_CLINICA = "fora-da-clinica";

/**
 * Colunas da grade do desktop (T7): uma por profissional ou por sala.
 * Em "sala", sessões fora da clínica ficam na coluna "Fora da clínica".
 * Nunca usa o ID como título.
 */
export function colunasDaAgenda<T extends SessaoAgrupavel>(
  sessoes: T[],
  modo: "profissional" | "sala",
  ref: { profissionais: { userId: string; nome: string }[]; salas: Sala[] },
): ColunaDaAgenda<T>[] {
  const porHora = [...sessoes].sort((a, b) => a.start_time.localeCompare(b.start_time));
  const colunas = new Map<string, ColunaDaAgenda<T>>();
  if (modo === "profissional") {
    for (const p of [...ref.profissionais].sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))) {
      colunas.set(p.userId, { id: p.userId, titulo: p.nome, sessoes: [] });
    }
    for (const s of porHora) {
      if (!colunas.has(s.therapist_user_id)) {
        colunas.set(s.therapist_user_id, {
          id: s.therapist_user_id,
          titulo: "Profissional fora da equipe",
          sessoes: [],
        });
      }
      colunas.get(s.therapist_user_id)!.sessoes.push(s);
    }
    return [...colunas.values()];
  }
  for (const sala of ref.salas.filter((x) => x.active !== false)) {
    colunas.set(sala.id, { id: sala.id, titulo: sala.name, sessoes: [] });
  }
  const fora: ColunaDaAgenda<T> = {
    id: COLUNA_FORA_DA_CLINICA,
    titulo: "Fora da clínica",
    sessoes: [],
  };
  for (const s of porHora) {
    if ((s.location ?? "clinica") !== "clinica" || !s.room_id) {
      fora.sessoes.push(s);
      continue;
    }
    if (!colunas.has(s.room_id)) {
      const sala = ref.salas.find((x) => x.id === s.room_id);
      colunas.set(s.room_id, {
        id: s.room_id,
        titulo: sala?.name ?? "Sala desativada",
        sessoes: [],
      });
    }
    colunas.get(s.room_id)!.sessoes.push(s);
  }
  const lista = [...colunas.values()];
  if (fora.sessoes.length > 0) lista.push(fora);
  return lista;
}
