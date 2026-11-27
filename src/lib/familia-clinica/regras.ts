// Regras puras das telas da família (fatia 1, parte C). Sem React, sem rede:
// testadas em src/lib/familia-clinica/__tests__/regras.test.ts.
import { APP_TIME_ZONE } from "@/lib/date";
import type {
  ClinicSessionStatus,
  FamilyClinicSession,
  LinkConsentDecision,
  SessionLocation,
  Specialty,
} from "./contrato";

const HOUR_MS = 3_600_000;

// ── Glossário de tela (doc 52 §2.5, coluna "A família vê") ──────────────────
export const STATUS_FAMILIA: Record<ClinicSessionStatus, string> = {
  agendada: "Marcada",
  realizada: "Aconteceu",
  falta_justificada: "Vocês avisaram que não iam",
  falta_nao_justificada: "Faltou sem aviso",
  cancelada_clinica: "A clínica cancelou",
  cancelada_terapeuta: "A clínica cancelou",
  reposicao: "Sessão para repor",
};

export const ESPECIALIDADE: Record<Specialty, string> = {
  aba: "ABA",
  fono: "Fono",
  to: "TO",
  psicologia: "Psicologia",
  fisioterapia: "Fisioterapia",
  psicomotricidade: "Psicomotricidade",
  musicoterapia: "Musicoterapia",
  psicopedagogia: "Psicopedagogia",
  outra: "Sessão",
};

/** "Fono com Bruno" ou só "Fono". */
export function tituloSessao(
  s: Pick<FamilyClinicSession, "specialty" | "professionalFirstName">,
): string {
  const esp = ESPECIALIDADE[s.specialty] ?? "Sessão";
  return s.professionalFirstName ? `${esp} com ${s.professionalFirstName}` : esp;
}

/** Local pelo nome: sala, "Em casa", "Na escola" ou "Online" (T11). */
export function rotuloLocal(location: SessionLocation, roomName: string | null): string {
  switch (location) {
    case "clinica":
      return roomName ? roomName : "Na clínica";
    case "domicilio":
      return "Em casa";
    case "escola":
      return "Na escola";
    case "online":
      return "Online";
  }
}

export function sessaoCancelada(status: ClinicSessionStatus): boolean {
  return status === "cancelada_clinica" || status === "cancelada_terapeuta";
}

// ── Datas no fuso de São Paulo (DX-20) ──────────────────────────────────────
function partes(iso: string): Record<string, string> {
  const fmt = new Intl.DateTimeFormat("pt-BR", {
    timeZone: APP_TIME_ZONE,
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const out: Record<string, string> = {};
  for (const p of fmt.formatToParts(new Date(iso))) out[p.type] = p.value;
  return out;
}

/** "2026-12-04" no fuso de São Paulo. */
export function diaLocal(iso: string): string {
  const p = partes(iso);
  return `${p.year}-${p.month}-${p.day}`;
}

/** "9h" ou "9h30". */
export function horaCurta(iso: string): string {
  const p = partes(iso);
  const h = String(Number(p.hour));
  return p.minute === "00" ? `${h}h` : `${h}h${p.minute}`;
}

/** "sexta, 04/12" */
export function diaCurto(iso: string): string {
  const p = partes(iso);
  const dia = p.weekday.replace("-feira", "");
  return `${dia}, ${p.day}/${p.month}`;
}

/** "Sexta, 04/12" */
export function diaCurtoMaiusculo(iso: string): string {
  const d = diaCurto(iso);
  return d.charAt(0).toUpperCase() + d.slice(1);
}

/** "27/11" */
export function dataCurta(iso: string): string {
  const p = partes(iso);
  return `${p.day}/${p.month}`;
}

/** "04/12, às 9h" para avisos que vão à clínica com a hora exata. */
export function dataHoraExata(iso: string): string {
  const p = partes(iso);
  return `${p.day}/${p.month}/${p.year}, ${p.hour}:${p.minute}`;
}

// ── Confirmação e aviso mínimo (T10, T11) ───────────────────────────────────
/** A confirmação pode ser mudada até o horário da sessão. Depois, os botões somem. */
export function podeResponder(
  s: Pick<FamilyClinicSession, "startsAt" | "status">,
  agora: Date,
): boolean {
  if (s.status !== "agendada" && s.status !== "reposicao") return false;
  return new Date(s.startsAt).getTime() > agora.getTime();
}

export interface AvisoMinimo {
  /** true quando o aviso chega com menos antecedência que a regra da clínica. */
  emCimaDaHora: boolean;
  horasDeAntecedencia: number;
  minNoticeHours: number;
}

/** Regra de aviso mínimo da clínica (clinic_attendance_policies.min_notice_hours). */
export function avaliarAvisoMinimo(
  s: Pick<FamilyClinicSession, "startsAt" | "minNoticeHours">,
  agora: Date,
): AvisoMinimo {
  const horas = (new Date(s.startsAt).getTime() - agora.getTime()) / HOUR_MS;
  return {
    emCimaDaHora: s.minNoticeHours > 0 && horas < s.minNoticeHours,
    horasDeAntecedencia: Math.max(0, Math.floor(horas)),
    minNoticeHours: s.minNoticeHours,
  };
}

/** "24 horas", "1 hora", "2 dias" */
export function textoHoras(h: number): string {
  if (h >= 48 && h % 24 === 0) return `${h / 24} dias`;
  return h === 1 ? "1 hora" : `${h} horas`;
}

// ── Próximas sessões e agrupamento por dia (T10) ────────────────────────────
export function proximasSessoes(
  sessoes: FamilyClinicSession[],
  agora: Date,
): FamilyClinicSession[] {
  return sessoes
    .filter((s) => new Date(s.startsAt).getTime() > agora.getTime() && !sessaoCancelada(s.status))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

/** Sessões do mesmo dia (fuso SP) da próxima sessão, por criança. */
export function sessoesDoProximoDia(
  sessoes: FamilyClinicSession[],
  agora: Date,
): FamilyClinicSession[] {
  const futuras = proximasSessoes(sessoes, agora);
  if (futuras.length === 0) return [];
  const dia = diaLocal(futuras[0].startsAt);
  return futuras.filter((s) => diaLocal(s.startsAt) === dia);
}

/** Agrupa as sessões por vínculo (uma criança por cartão), na ordem da próxima sessão. */
export function agruparPorVinculo(
  sessoes: FamilyClinicSession[],
  agora: Date,
): FamilyClinicSession[][] {
  const mapa = new Map<string, FamilyClinicSession[]>();
  for (const s of sessoes) {
    const lista = mapa.get(s.linkId) ?? [];
    lista.push(s);
    mapa.set(s.linkId, lista);
  }
  const grupos = [...mapa.values()];
  const chave = (g: FamilyClinicSession[]) => proximasSessoes(g, agora)[0]?.startsAt ?? "9999";
  return grupos.sort((a, b) => chave(a).localeCompare(chave(b)));
}

// ── Consentimento (T6) ──────────────────────────────────────────────────────
export interface EstadoConsentimento {
  vinculoClinica: boolean;
  /** Fatia 2. Nesta fatia a caixa não aparece e fica sempre false. */
  planoSaude: boolean;
}

/** Nenhuma opção vem marcada. */
export const CONSENTIMENTO_INICIAL: EstadoConsentimento = Object.freeze({
  vinculoClinica: false,
  planoSaude: false,
});

export function podeAceitar(c: EstadoConsentimento): boolean {
  return c.vinculoClinica === true;
}

/**
 * Só as finalidades MARCADAS viram decisão (UX52-T6-01: aceitar só a caixa 1
 * registra 1 finalidade; nenhuma opcional fica registrada).
 */
export function decisoesDoConsentimento(
  c: EstadoConsentimento,
  fatia: 1 | 2 = 1,
): LinkConsentDecision[] {
  const out: LinkConsentDecision[] = [];
  if (c.vinculoClinica) out.push({ purpose: "vinculo_clinica", granted: true });
  if (fatia >= 2 && c.planoSaude) out.push({ purpose: "plano_saude", granted: true });
  return out;
}

// ── Outros ──────────────────────────────────────────────────────────────────
/** a***@exemplo.com (o servidor já manda mascarado; isto é defesa extra). */
export function mascararEmail(email: string): string {
  const [user, domain] = email.split("@");
  if (!domain) return "***";
  return `${user.charAt(0)}***@${domain}`;
}

export const LIMITE_RECADO = 200;

export function idadeEmAnos(birthDate: string, agora: Date): number {
  const [y, m, d] = birthDate.split("-").map(Number);
  const hoje = diaLocal(agora.toISOString()).split("-").map(Number);
  let idade = hoje[0] - y;
  if (hoje[1] < m || (hoje[1] === m && hoje[2] < d)) idade -= 1;
  return Math.max(0, idade);
}

export function textoIdade(birthDate: string, agora: Date): string {
  const i = idadeEmAnos(birthDate, agora);
  return i === 1 ? "1 ano" : `${i} anos`;
}

/** "03/05/2020" */
export function dataNascimento(birthDate: string): string {
  const [y, m, d] = birthDate.split("-");
  return `${d}/${m}/${y}`;
}

/** sessionStorage: convite da família aberto sem sessão (volta depois do login). */
export const PENDING_FAMILY_INVITE_KEY = "teamo:pendingFamilyInvite";

/** S5: formato do token do convite (base64url, 32 a 128). Fora disso, não guarda nem navega. */
export const FAMILY_INVITE_TOKEN_RE = /^[A-Za-z0-9_-]{32,128}$/;

// ── Liga/desliga (A14 e S5) ───────────────────────────────────────────────
export type ModoFamiliaClinica = "desligado" | "prototipo" | "servidor";

/** VITE_FAMILIA_CLINICA_MODO: só "prototipo" ou "servidor" ligam. */
export function modoFamiliaClinica(valor: unknown): ModoFamiliaClinica {
  return valor === "prototipo" || valor === "servidor" ? valor : "desligado";
}

/** S5: a rota /convite-familia só age (guarda token, mostra, redireciona) ligada e com token válido. */
export function conviteFamiliaAtivo(modo: ModoFamiliaClinica | string, token: unknown): boolean {
  return modo !== "desligado" && typeof token === "string" && FAMILY_INVITE_TOKEN_RE.test(token);
}

interface Armazenamento {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
  removeItem(k: string): void;
}

/**
 * Rota do convite sem login: guarda o token para voltar depois do login.
 * Desligada ou com token malformado, não toca no armazenamento.
 */
export function guardarConvitePendente(st: Armazenamento, modo: string, token: string): boolean {
  if (!conviteFamiliaAtivo(modo, token)) return false;
  st.setItem(PENDING_FAMILY_INVITE_KEY, token);
  return true;
}

/**
 * Início depois do login: lê e apaga o token guardado (aparelho compartilhado) e
 * devolve para onde ir. Desligada, apaga sem redirecionar.
 */
export function consumirConvitePendente(st: Armazenamento, modo: string): string | null {
  const pendente = st.getItem(PENDING_FAMILY_INVITE_KEY);
  if (pendente !== null) st.removeItem(PENDING_FAMILY_INVITE_KEY);
  return pendente && conviteFamiliaAtivo(modo, pendente) ? pendente : null;
}
