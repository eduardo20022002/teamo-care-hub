// ─── Novo agendamento: regras puras do formulário (doc 52, T8) ───────────────
// Sem React e sem rede, para testar em vitest. O componente NovoAgendamento.tsx
// reexporta o que for útil fora daqui.

import { addDaysISO } from "@/lib/date";
import {
  normalizar,
  SEMANAS_MAX,
  SEMANAS_MIN,
  type AutorizacaoResumo,
  type PedidoAgendamento,
  type Sala,
} from "./agendamento";
import type { Especialidade, LocalSessao, TipoSessao } from "./glossario";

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
  1: ["patientId", "therapistId"],
  2: ["roomId", "endereco", "diaDaSemana", "horario"],
  3: ["aPartirDe", "semanas"],
};

export type ErrosDoFormulario = Partial<Record<CampoAgendamento, string>>;

export function validarFormulario(f: FormularioAgendamento, hoje: string): ErrosDoFormulario {
  const e: ErrosDoFormulario = {};
  if (!f.patientId) e.patientId = "Escolha a criança na lista.";
  if (!f.therapistId) e.therapistId = "Escolha na lista quem vai atender.";
  if (f.local === "clinica" && !f.roomId) e.roomId = "Escolha a sala.";
  if ((f.local === "domicilio" || f.local === "escola") && !f.endereco.trim())
    e.endereco = "Escreva o endereço.";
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

/** Papéis que atendem e podem aparecer em "Profissional". */
export const PAPEIS_QUE_ATENDEM = ["therapist", "at", "coordinator"] as const;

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

// ─── Criação no servidor atual ──────────────────────────────────────────────

export type ItemDoPlano = {
  data: string;
  cobertura: "coberta" | "pendente_autorizacao" | "particular" | "nao_verificada";
};

export type BlocoDeCriacao = {
  inicio: string;
  fim: string;
  datas: string[];
  cobertura: ItemDoPlano["cobertura"];
};

/**
 * O servidor de hoje cria uma regra semanal (starts_on a ends_on) e gera todas
 * as semanas do intervalo. Para respeitar as datas puladas ("Marcar só as 5
 * livres") e a cobertura de cada data, o plano vira blocos de semanas seguidas
 * com a mesma cobertura; cada bloco é uma regra.
 */
export function blocosDeCriacao(plano: ItemDoPlano[]): BlocoDeCriacao[] {
  const ordenado = [...plano].sort((a, b) => a.data.localeCompare(b.data));
  const blocos: BlocoDeCriacao[] = [];
  for (const item of ordenado) {
    const ultimo = blocos[blocos.length - 1];
    if (ultimo && ultimo.cobertura === item.cobertura && addDaysISO(ultimo.fim, 7) === item.data) {
      ultimo.fim = item.data;
      ultimo.datas.push(item.data);
    } else {
      blocos.push({
        inicio: item.data,
        fim: item.data,
        datas: [item.data],
        cobertura: item.cobertura,
      });
    }
  }
  return blocos;
}

/**
 * weeks_ahead da Edge Function conta a partir de hoje (não de starts_on).
 * Devolve semanas suficientes para alcançar o fim do bloco (1 a 52).
 */
/** Dias corridos de inicio a fim, contando os dois (mínimo 1). */
export function diasNoIntervalo(inicio: string, fim: string): number {
  const [y1, m1, d1] = inicio.split("-").map(Number);
  const [y2, m2, d2] = fim.split("-").map(Number);
  return Math.max(
    1,
    Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000) + 1,
  );
}

export function semanasAteOFim(hoje: string, fim: string): number {
  const dias = diasNoIntervalo(hoje, fim) - 1;
  return Math.min(52, Math.max(1, Math.ceil((dias + 1) / 7) + 1));
}

export function textoDeSucesso(n: number): string {
  return n === 1 ? "1 sessão marcada." : `${n} sessões marcadas.`;
}

export const ERRO_AO_SALVAR =
  "Não conseguimos salvar. Nada se perdeu do que você escreveu. Tente de novo.";
export const ERRO_CONFLITO =
  "Não conseguimos verificar conflitos agora. Nada foi marcado. Tente de novo.";
export const AVISO_FORA_DA_CLINICA =
  "Marcar fora da clínica fica disponível com a atualização do servidor desta etapa.";

/** Erro do servidor em texto legível (nunca a mensagem técnica). */
export function textoDoErroAoSalvar(erro: string | undefined | null): string {
  if (erro?.includes("PREMIUM_REQUIRED")) {
    return "Marcar sessões pela agenda faz parte do plano Premium da clínica. Nada foi marcado. Fale com a coordenação da clínica para ativar o plano.";
  }
  if (erro === "Acesso negado.")
    return "Seu acesso não permite marcar sessões nesta clínica. Fale com a coordenação da clínica.";
  return ERRO_AO_SALVAR;
}

// ─── Sem cobertura: escolha "particular" ────────────────────────────────────

export type ConsentimentoParticular = { concordou: boolean; quem: string; quando: string };

/** Motivo de "Continuar" estar desabilitado, ou null quando pode continuar. */
export function motivoParaNaoContinuar(
  saida: "aguardando" | "so_cobertas" | "particular",
  c: ConsentimentoParticular,
): string | null {
  if (saida !== "particular") return null;
  if (!c.concordou)
    return "Para continuar, marque a caixa dizendo que o responsável financeiro concordou.";
  if (!c.quem.trim() || !c.quando) return "Para continuar, diga quem concordou e quando.";
  return null;
}

// ─── Autorização do plano (resolução provisória, parte D substitui) ─────────

export type AutorizacaoBruta = {
  id: string;
  patient_profile_id: string;
  insurance_plan: string;
  valid_until: string;
  sessions_remaining: number;
  status: string;
  archived?: boolean;
  specialty?: string | null;
};

/** Autorização ativa da criança com o vencimento mais distante. */
export function escolherAutorizacao(
  rows: AutorizacaoBruta[],
  patientId: string,
  hoje: string,
): AutorizacaoResumo | null {
  const ativas = rows
    .filter(
      (r) =>
        r.patient_profile_id === patientId &&
        !r.archived &&
        (r.status === "ativa" || r.status === "vencendo") &&
        r.valid_until.slice(0, 10) >= hoje,
    )
    .sort((a, b) => b.valid_until.localeCompare(a.valid_until));
  const a = ativas[0];
  if (!a) return null;
  return {
    id: a.id,
    plano: a.insurance_plan,
    restantes: Math.max(0, a.sessions_remaining ?? 0),
    validaAte: a.valid_until.slice(0, 10),
    especialidade: a.specialty ?? null,
  };
}

/** Salas ativas, em ordem de nome. */
export function salasAtivas(salas: Sala[]): Sala[] {
  return salas
    .filter((s) => s.active !== false)
    .sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));
}
