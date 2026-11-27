// ─── Presença e falta: regras puras (doc 52, T9; DX-06) ──────────────────────

import { horaCurta } from "./agendamento";
import type { StatusSessao } from "./glossario";

export const DESFAZER_MS = 10_000;

export type MarcaPresenca = "veio" | "faltou_avisou" | "faltou_sem_aviso";

export function statusDaMarca(m: MarcaPresenca): StatusSessao {
  return m === "veio"
    ? "realizada"
    : m === "faltou_avisou"
      ? "falta_justificada"
      : "falta_nao_justificada";
}

/** Motivos da falta avisada (códigos de absence_reason_code da parte A). */
export const MOTIVOS_FALTA_AVISADA = [
  { codigo: "doenca", rotulo: "Doença" },
  { codigo: "consulta_medica", rotulo: "Consulta médica" },
  { codigo: "compromisso_familiar", rotulo: "Compromisso da família" },
  { codigo: "outro", rotulo: "Outro motivo" },
] as const;

export type MotivoFalta = (typeof MOTIVOS_FALTA_AVISADA)[number]["codigo"];

/**
 * Motivo enviado junto com a falta. A migração da parte A (20261127100200)
 * exige absence_reason_code em toda falta nova (doc 65 item 1): "sem_aviso"
 * quando a família não avisou; o motivo escolhido quando avisou.
 */
export function motivoDaMarca(
  m: MarcaPresenca,
  motivo: MotivoFalta = "outro",
): { absenceReasonCode: string; absenceNotifiedBy: string | null } | null {
  if (m === "veio") return null;
  if (m === "faltou_sem_aviso") return { absenceReasonCode: "sem_aviso", absenceNotifiedBy: null };
  return { absenceReasonCode: motivo, absenceNotifiedBy: "familia" };
}

/** Os botões só aparecem em sessão de hoje ou do passado, ainda agendada. */
export function mostraBotoesDePresenca(
  s: { session_date: string; status: string },
  hoje: string,
): boolean {
  return s.status === "agendada" && s.session_date <= hoje;
}

/** Sessão de mais de 7 dias atrás sem presença: etiqueta âmbar e entra na contagem do Hoje. */
export function presencaAtrasada(
  s: { session_date: string; status: string },
  hoje: string,
  limite: string,
): boolean {
  return s.status === "agendada" && s.session_date < hoje && s.session_date <= limite;
}

export function avisoDaMarca(m: MarcaPresenca): string {
  return m === "veio" ? "Presença marcada." : "Falta registrada.";
}

/** Nome acessível completo, ex.: "Marcar que Criança QA 1 veio à sessão das 9h". */
export function nomeAcessivelVeio(crianca: string, inicio: string): string {
  return `Marcar que ${crianca} veio à sessão das ${horaCurta(inicio)}`;
}

export function nomeAcessivelFaltou(crianca: string, inicio: string): string {
  return `Marcar que ${crianca} faltou à sessão das ${horaCurta(inicio)}`;
}
