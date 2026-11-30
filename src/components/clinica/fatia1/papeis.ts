// ─── Menu e permissões por papel da clínica (doc 52, seção 3.3 e T1) ─────────
// Fonte única da matriz de papéis nas TELAS. O servidor continua sendo quem
// decide o acesso (getClinicMembership / RLS); aqui só escondemos o que o papel
// não usa e mostramos a tela de "sem permissão" quando a URL é aberta direto.

export type PapelClinica =
  | "coordinator"
  | "receptionist"
  | "therapist"
  // Papéis da fatia 2 (já aceitos pelo banco na migração 20261127100000 da parte A).
  | "at"
  | "supervisor"
  | "billing";

export const PAPEIS_CONHECIDOS: readonly PapelClinica[] = [
  "coordinator",
  "receptionist",
  "therapist",
  "at",
  "supervisor",
  "billing",
];

export function normalizarPapel(role: string | null | undefined): PapelClinica | null {
  return PAPEIS_CONHECIDOS.includes(role as PapelClinica) ? (role as PapelClinica) : null;
}

/** Nome do papel em linguagem simples, sem gênero presumido (doc 03). */
export const NOME_DO_PAPEL: Record<PapelClinica, string> = {
  coordinator: "coordenação",
  receptionist: "recepção",
  therapist: "terapeuta",
  at: "aplicação (AT)",
  supervisor: "supervisão",
  billing: "faturamento",
};

export type ItemMenu = {
  id: "hoje" | "agenda" | "pacientes" | "convenios" | "avaliacoes" | "equipe" | "configuracoes";
  rotulo: string;
  to:
    | "/clinica"
    | "/clinica/agenda"
    | "/clinica/pacientes"
    | "/clinica/financeiro"
    | "/clinica/avaliacoes"
    | "/clinica/equipe"
    | "/clinica/configuracoes";
  papeis: readonly PapelClinica[];
};

// Ordem = ordem visual. "Grupos" fica fora do menu até funcionar no servidor
// (UX52-T1-05). "Fila de espera" virou aba de Pacientes (doc 52, T2).
// "Convênios" aponta para /clinica/financeiro até a parte D renomear a rota.
export const ITENS_MENU: readonly ItemMenu[] = [
  {
    id: "hoje",
    rotulo: "Hoje",
    to: "/clinica",
    papeis: ["coordinator", "receptionist", "therapist", "at", "supervisor"],
  },
  {
    id: "agenda",
    rotulo: "Agenda",
    to: "/clinica/agenda",
    papeis: ["coordinator", "receptionist", "therapist", "at", "supervisor"],
  },
  {
    id: "pacientes",
    rotulo: "Pacientes",
    to: "/clinica/pacientes",
    papeis: ["coordinator", "receptionist", "therapist", "at", "supervisor", "billing"],
  },
  {
    id: "convenios",
    rotulo: "Convênios",
    to: "/clinica/financeiro",
    // Recepção vê em modo consulta, sem valores (decisão do Atlas, doc 65 item 5).
    papeis: ["coordinator", "receptionist", "billing"],
  },
  {
    id: "avaliacoes",
    rotulo: "Avaliações",
    to: "/clinica/avaliacoes",
    papeis: ["coordinator", "therapist"],
  },
  { id: "equipe", rotulo: "Equipe", to: "/clinica/equipe", papeis: ["coordinator"] },
  {
    id: "configuracoes",
    rotulo: "Configurações",
    to: "/clinica/configuracoes",
    papeis: ["coordinator"],
  },
];

export function menuDoPapel(papel: PapelClinica | null): ItemMenu[] {
  if (!papel) return [];
  return ITENS_MENU.filter((i) => i.papeis.includes(papel));
}

/** Barra inferior do celular: até 4 itens; o resto vai para "Mais" (T1). */
export function barraInferior(papel: PapelClinica | null): { fixos: ItemMenu[]; mais: ItemMenu[] } {
  const itens = menuDoPapel(papel);
  const fixos = itens
    .filter((i) => i.id === "hoje" || i.id === "agenda" || i.id === "pacientes")
    .slice(0, 3);
  const mais = itens.filter((i) => !fixos.includes(i));
  return { fixos, mais };
}

// Rotas que existem fora do menu e quem pode abri-las.
const ROTAS_EXTRAS: { prefixo: string; papeis: readonly PapelClinica[] }[] = [
  { prefixo: "/clinica/fila", papeis: ["coordinator", "receptionist"] },
  { prefixo: "/clinica/grupos", papeis: ["coordinator"] },
  { prefixo: "/clinica/agenda/reposicoes", papeis: ["coordinator", "receptionist"] },
  { prefixo: "/clinica/onboarding", papeis: ["coordinator"] },
];

/** O papel pode abrir esta rota? Usado para mostrar a tela de "sem permissão". */
export function podeAbrir(papel: PapelClinica | null, pathname: string): boolean {
  if (!papel) return false;
  const caminho = pathname.replace(/\/+$/, "") || "/clinica";
  const extra = ROTAS_EXTRAS.find(
    (r) => caminho === r.prefixo || caminho.startsWith(r.prefixo + "/"),
  );
  if (extra) return extra.papeis.includes(papel);
  // Item de menu mais específico que casa com o caminho.
  const candidatos = ITENS_MENU.filter((i) =>
    i.to === "/clinica"
      ? caminho === "/clinica"
      : caminho === i.to || caminho.startsWith(i.to + "/"),
  ).sort((a, b) => b.to.length - a.to.length);
  if (candidatos.length === 0) return papel === "coordinator";
  return candidatos[0].papeis.includes(papel);
}

export function itemAtivo(item: ItemMenu, pathname: string): boolean {
  const caminho = pathname.replace(/\/+$/, "") || "/clinica";
  return item.to === "/clinica"
    ? caminho === "/clinica"
    : caminho === item.to || caminho.startsWith(item.to + "/");
}

/** Para onde a pessoa da clínica vai ao entrar (T1, matriz 3.3). */
export function destinoAoEntrar(
  papel: PapelClinica | null,
): "/clinica" | "/clinica/financeiro" | "/dashboard" {
  if (!papel) return "/dashboard";
  if (papel === "billing") return "/clinica/financeiro";
  return "/clinica";
}

// ─── Capacidades usadas pelas telas ─────────────────────────────────────────

export const pode = {
  /** Novo agendamento: coordenação e recepção (T8; o terapeuta não agenda na fatia 1). */
  agendar: (p: PapelClinica | null) => p === "coordinator" || p === "receptionist",
  /** Presença: todos que atendem; terapeuta e AT só nas próprias sessões (T9). */
  marcarPresenca: (p: PapelClinica | null, ehDaPessoa: boolean) =>
    p === "coordinator" ||
    p === "receptionist" ||
    ((p === "therapist" || p === "at") && ehDaPessoa),
  /** Ver a agenda inteira da clínica (T7). */
  verAgendaToda: (p: PapelClinica | null) => p === "coordinator" || p === "receptionist",
  /** Cadastrar, editar e arquivar paciente (T3/T4). */
  editarPaciente: (p: PapelClinica | null) => p === "coordinator" || p === "receptionist",
  /** Ver a aba "Fila de espera" em Pacientes (T2). */
  verFila: (p: PapelClinica | null) => p === "coordinator" || p === "receptionist",
  /**
   * Convidar a família (T5). Segue o servidor (INVITE_ROLES, links.service.ts):
   * coordenação e recepção (decisão do Atlas, INT-1 e INT-2).
   */
  convidarFamilia: (p: PapelClinica | null) => p === "coordinator" || p === "receptionist",
  /** Arquivar paciente: só a coordenação (archivePatient, patients.service.ts). */
  arquivarPaciente: (p: PapelClinica | null) => p === "coordinator",
  /** Desfazer a conexão com a família: só a coordenação (T12). */
  desfazerConexao: (p: PapelClinica | null) => p === "coordinator",
  /** Convênios só para consulta (sem editar, sem valores): recepção (doc 65 item 5). */
  consultarConvenios: (p: PapelClinica | null) => p === "receptionist",
  /** Bloco "Requer atenção" (convênio) no Hoje: coordenação (T1). */
  verRequerAtencao: (p: PapelClinica | null) => p === "coordinator",
  /** Ver CPF do paciente (T3-05: terapeuta não vê). */
  verCpf: (p: PapelClinica | null) => p === "coordinator" || p === "receptionist",
};
