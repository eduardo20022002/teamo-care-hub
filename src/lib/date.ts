/**
 * Helpers de data com fuso explícito.
 *
 * Por que existe: `new Date().toISOString().slice(0, 10)` devolve a data em UTC. Em São Paulo
 * (UTC-3), das 21h à meia-noite isso já é "amanhã", e um registro feito às 23h era salvo com a
 * data do dia seguinte. Do mesmo jeito, `created_at.slice(0, 10)` mostrava a data UTC de um
 * timestamp, e `new Date("2026-05-23")` vira meia-noite UTC (= 22/05 21h no Brasil).
 *
 * Regra geral:
 * - "Hoje" e datas derivadas de um instante (timestamps) -> `todayISODate` / `isoDateInTimeZone`,
 *   sempre no fuso do app (America/Sao_Paulo), inclusive no servidor (que roda em UTC).
 * - Datas montadas com aritmética de calendário local (setDate, getDay...) -> `toLocalISODate`.
 * - Strings "YYYY-MM-DD" que precisam virar Date -> `parseISODateLocal`.
 *
 * Este arquivo não tem imports: roda no Node puro (testes com `node --test`).
 */

/** Fuso de referência do app. Fixo para que cliente e servidor concordem sobre o "hoje". */
export const APP_TIME_ZONE = "America/Sao_Paulo";

const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const pad2 = (n: number): string => String(n).padStart(2, "0");

const ymdFormatters = new Map<string, Intl.DateTimeFormat>();

function ymdFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = ymdFormatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });
    ymdFormatters.set(timeZone, fmt);
  }
  return fmt;
}

/**
 * Data civil "YYYY-MM-DD" de um instante no fuso indicado (padrão: São Paulo).
 * Aceita Date, epoch em ms ou string ISO (ex.: `created_at` timestamptz do Supabase).
 * Uma string que já é só-data ("YYYY-MM-DD") é devolvida como está, sem conversão de fuso.
 * Entrada inválida: devolve os 10 primeiros caracteres da string (comportamento antigo) ou "".
 */
export function isoDateInTimeZone(
  instant: Date | string | number,
  timeZone: string = APP_TIME_ZONE,
): string {
  if (typeof instant === "string" && DATE_ONLY_RE.test(instant)) return instant;
  const date = instant instanceof Date ? instant : new Date(instant);
  if (Number.isNaN(date.getTime())) {
    return typeof instant === "string" ? instant.slice(0, 10) : "";
  }
  let year = "";
  let month = "";
  let day = "";
  for (const part of ymdFormatter(timeZone).formatToParts(date)) {
    if (part.type === "year") year = part.value;
    else if (part.type === "month") month = part.value;
    else if (part.type === "day") day = part.value;
  }
  return `${year.padStart(4, "0")}-${month}-${day}`;
}

/** "Hoje" como "YYYY-MM-DD" no fuso do app (não no UTC, nem no fuso da máquina). */
export function todayISODate(now: Date = new Date(), timeZone: string = APP_TIME_ZONE): string {
  return isoDateInTimeZone(now, timeZone);
}

/**
 * "YYYY-MM-DD" a partir dos componentes LOCAIS do Date (getFullYear/getMonth/getDate).
 * Use para datas construídas com aritmética de calendário local (setDate, getDay, início da
 * semana...), em que o Date representa um dia do calendário e não um instante.
 */
export function toLocalISODate(d: Date): string {
  return `${String(d.getFullYear()).padStart(4, "0")}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/**
 * Soma (ou subtrai) dias a uma data "YYYY-MM-DD". Aritmética pura de calendário, feita em UTC
 * sobre a string, sem depender de fuso nem de horário de verão.
 */
export function addDaysISO(iso: string, days: number): string {
  const m = DATE_ONLY_RE.exec(iso.slice(0, 10));
  if (!m) return iso;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + days));
  return d.toISOString().slice(0, 10);
}

/**
 * Converte "YYYY-MM-DD" em Date à meia-noite LOCAL (evita o bug de `new Date("2026-05-23")`,
 * que é meia-noite UTC e aparece como 22/05 no Brasil). Timestamps completos seguem para
 * `new Date(iso)`, pois já representam um instante.
 */
export function parseISODateLocal(iso: string): Date {
  const m = DATE_ONLY_RE.exec(iso);
  if (!m) return new Date(iso);
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

/**
 * Formata um instante em pt-BR no fuso do app. Padrão: "26/11/2026 23:00".
 * Strings só-data são tratadas como dia civil (sem deslocamento de fuso).
 */
export function formatDateTimeLocal(
  instant: Date | string | number,
  opts: Intl.DateTimeFormatOptions = {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  },
  timeZone: string = APP_TIME_ZONE,
): string {
  if (typeof instant === "string" && DATE_ONLY_RE.test(instant)) {
    return parseISODateLocal(instant).toLocaleDateString("pt-BR", opts);
  }
  const date = instant instanceof Date ? instant : new Date(instant);
  if (Number.isNaN(date.getTime())) return typeof instant === "string" ? instant : "";
  return date.toLocaleString("pt-BR", { ...opts, timeZone });
}
