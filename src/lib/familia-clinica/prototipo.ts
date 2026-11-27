// Gateway de PROTÓTIPO (A14: o lado da família vai à demo como "próxima
// etapa"). Tudo em memória, no navegador. Só dados fictícios "QA". Nenhuma
// chamada de rede. Ligado só quando VITE_FAMILIA_CLINICA_MODO=prototipo.
import type {
  AcceptLinkInput,
  AcceptLinkResult,
  FamiliaClinicaGateway,
  FamilyChildOption,
  FamilyClinicLink,
  FamilyClinicSession,
  FamilyLinkInvitePreview,
  InviteState,
  LinkConsentRecorder,
  NotifyAbsenceInput,
  WriteResult,
} from "./contrato";

export type CenarioConvite =
  | "valido"
  | "vencido"
  | "outro_email"
  | "usado"
  | "cancelado"
  | "cuidador"
  | "ja_conectada"
  | "falha_rede";

export const CENARIOS: CenarioConvite[] = [
  "valido",
  "vencido",
  "outro_email",
  "usado",
  "cancelado",
  "cuidador",
  "ja_conectada",
  "falha_rede",
];

const CLINICA = "Clínica QA";
const TELEFONE = "(81) 0000-0000";
const HOUR = 3_600_000;

interface Estado {
  cenario: CenarioConvite;
  links: FamilyClinicLink[];
  sessions: FamilyClinicSession[];
  /** Livro de consentimento simulado (para o teste UX52-T6-01). */
  consentLedger: Array<{ purpose: string; granted: boolean; termVersion: string; at: string }>;
  falharEscrita: boolean;
}

const DIA_MS = 24 * HOUR;
const fmtSP = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  weekday: "short",
});

/** Data (AAAA-MM-DD) e dia da semana em São Paulo. */
function diaSP(d: Date): { ymd: string; util: boolean } {
  const p: Record<string, string> = {};
  for (const x of fmtSP.formatToParts(d)) p[x.type] = x.value;
  return { ymd: `${p.year}-${p.month}-${p.day}`, util: p.weekday !== "Sat" && p.weekday !== "Sun" };
}

/**
 * Design R4: dados fictícios plausíveis. Só dias úteis e entre 8h e 18h.
 * `n` = n-ésimo dia útil depois de hoje (negativo: antes de hoje).
 */
export function diaUtilHora(base: Date, n: number, hora: number, minuto = 0): string {
  const h = Math.min(18, Math.max(8, hora));
  const passo = n >= 0 ? 1 : -1;
  let faltam = Math.abs(n);
  let d = new Date(base.getTime());
  while (faltam > 0) {
    d = new Date(d.getTime() + passo * DIA_MS);
    if (diaSP(d).util) faltam--;
  }
  // Hora local de São Paulo (UTC-3, sem horário de verão desde 2019).
  return new Date(
    `${diaSP(d).ymd}T${String(h).padStart(2, "0")}:${String(minuto).padStart(2, "0")}:00-03:00`,
  ).toISOString();
}

function sessao(
  id: string,
  startsAt: string,
  extra: Partial<FamilyClinicSession> = {},
): FamilyClinicSession {
  return {
    id,
    linkId: "link-qa-1",
    clinicName: CLINICA,
    clinicPhone: TELEFONE,
    childName: "Criança QA 1",
    specialty: "fono",
    professionalFirstName: "Bruno",
    location: "clinica",
    roomName: "Sala 2",
    startsAt,
    endsAt: new Date(new Date(startsAt).getTime() + 50 * 60_000).toISOString(),
    status: "agendada",
    familyConfirmation: "pendente",
    familyConfirmedAt: null,
    minNoticeHours: 24,
    replacementPlanned: false,
    ...extra,
  };
}

function sessoesIniciais(agora: Date): FamilyClinicSession[] {
  // Próximo dia útil, 8h: testa a regra de aviso mínimo (UX52-T11-01).
  const proxima8h = diaUtilHora(agora, 1, 8);
  const horasAte = (new Date(proxima8h).getTime() - agora.getTime()) / HOUR;
  return [
    sessao("s-em-3h", proxima8h, {
      // 24 h; se o próximo dia útil estiver mais longe (fim de semana), 2 a 7 dias.
      minNoticeHours: Math.min(168, Math.max(24, Math.ceil(horasAte / 24) * 24)),
      linkId: "link-qa-2",
      childName: "Criança QA 2",
      specialty: "to",
      professionalFirstName: "Carla",
      roomName: "Sala 1",
    }),
    // Daqui a 2 dias: 3 sessões no mesmo dia (UX52-T10-01).
    sessao("s-d2-9h", diaUtilHora(agora, 2, 9)),
    sessao("s-d2-10h", diaUtilHora(agora, 2, 10), {
      specialty: "to",
      professionalFirstName: "Carla",
      roomName: "Sala 1",
    }),
    sessao("s-d2-14h", diaUtilHora(agora, 2, 14), {
      specialty: "aba",
      professionalFirstName: "Dani",
      location: "domicilio",
      roomName: null,
    }),
    sessao("s-d5", diaUtilHora(agora, 4, 9)),
    sessao("s-cancelada", diaUtilHora(agora, 3, 15), {
      status: "cancelada_clinica",
      replacementPlanned: true,
      specialty: "psicologia",
      professionalFirstName: "Eva",
      location: "online",
      roomName: null,
    }),
    // Passada.
    sessao("s-passada", diaUtilHora(agora, -1, 9), {
      status: "realizada",
      familyConfirmation: "confirmada",
    }),
  ];
}

function linksIniciais(agora: Date): FamilyClinicLink[] {
  return [
    linkInicial(agora),
    {
      ...linkInicial(agora),
      linkId: "link-qa-2",
      childId: "child-qa-2",
      childName: "Criança QA 2",
    },
  ];
}

function linkInicial(agora: Date): FamilyClinicLink {
  return {
    linkId: "link-qa-1",
    clinicName: CLINICA,
    clinicPhone: TELEFONE,
    childId: "child-qa-1",
    childName: "Criança QA 1",
    linkedAt: agora.toISOString(),
    status: "ativo",
    revokedAt: null,
    revokedBySide: null,
    termVersion: "2026-11-27.v1-qa",
    revokeNoticeSeen: false,
  };
}

function criancas(cenario: CenarioConvite): FamilyChildOption[] {
  return [
    {
      id: "child-qa-1",
      name: "Criança QA 1",
      birthDate: "2020-05-03",
      alreadyLinkedToThisClinic: cenario === "ja_conectada",
    },
    {
      id: "child-qa-2",
      name: "Criança QA 2",
      birthDate: "2017-09-12",
      alreadyLinkedToThisClinic: false,
    },
  ];
}

const espera = (ms = 250) => new Promise((r) => setTimeout(r, ms));
const agoraIso = () => new Date().toISOString();

/** Gravação de consentimento simulada (implementação de LinkConsentRecorder). */
function criarRecorder(estado: Estado): LinkConsentRecorder {
  return {
    async acceptAndRecord(input: AcceptLinkInput): Promise<AcceptLinkResult> {
      await espera();
      if (estado.cenario === "falha_rede") return { ok: false, code: "NETWORK" };
      if (!input.decisions.some((d) => d.purpose === "vinculo_clinica" && d.granted)) {
        return { ok: false, code: "CONSENT_REQUIRED" };
      }
      const pedida = input.child;
      if (pedida.kind === "existente") {
        const c = criancas(estado.cenario).find((x) => x.id === pedida.childId);
        if (!c) return { ok: false, code: "NOT_CHILD_OWNER" };
        if (c.alreadyLinkedToThisClinic) return { ok: false, code: "ALREADY_LINKED" };
      }
      for (const d of input.decisions) {
        estado.consentLedger.push({
          purpose: d.purpose,
          granted: d.granted,
          termVersion: input.termVersion,
          at: agoraIso(),
        });
      }
      const escolha = input.child;
      const nome =
        escolha.kind === "existente"
          ? (criancas(estado.cenario).find((x) => x.id === escolha.childId)?.name ?? "Criança QA 1")
          : "Criança QA 1";
      const agora = new Date();
      estado.links = [{ ...linkInicial(agora), childName: nome }];
      estado.sessions = sessoesIniciais(agora)
        .filter((s) => s.linkId === "link-qa-1")
        .map((s) => ({ ...s, childName: nome }));
      return { ok: true, childName: nome, clinicName: CLINICA };
    },
  };
}

export interface PrototipoGateway extends FamiliaClinicaGateway {
  setCenario(c: CenarioConvite): void;
  /** Liga/desliga falha de rede nas escritas (E1 do F3, E5, erro de desfazer). */
  setFalharEscrita(v: boolean): void;
  /** Clínica desfaz o vínculo (para mostrar o aviso E3 do lado da família). */
  simularClinicaDesfez(): void;
  reset(opts?: { conectado?: boolean }): void;
  consentLedger(): Estado["consentLedger"];
}

export function criarGatewayPrototipo(
  opts: { conectado?: boolean; cenario?: CenarioConvite; agora?: () => Date } = {},
): PrototipoGateway {
  const agora = opts.agora?.() ?? new Date();
  const estado: Estado = {
    cenario: opts.cenario ?? "valido",
    links: opts.conectado === false ? [] : linksIniciais(agora),
    sessions: opts.conectado === false ? [] : sessoesIniciais(agora),
    consentLedger: [],
    falharEscrita: false,
  };
  const recorder = criarRecorder(estado);

  const escrever = async (fn: () => WriteResult): Promise<WriteResult> => {
    await espera();
    if (estado.falharEscrita) return { ok: false, code: "NETWORK" };
    return fn();
  };

  const ativos = () =>
    new Set(estado.links.filter((l) => l.status === "ativo").map((l) => l.linkId));

  return {
    kind: "prototipo",

    async getInvite(_token: string): Promise<FamilyLinkInvitePreview> {
      await espera();
      const c = estado.cenario;
      const state: InviteState =
        c === "vencido" || c === "outro_email" || c === "usado" || c === "cancelado" ? c : "valido";
      return {
        state,
        clinicName: CLINICA,
        clinicPhone: TELEFONE,
        clinicEmail: "contato@clinica-qa.example.com",
        invitedEmailMasked: "a***@example.com",
        viewerEmailMasked: estado.cenario === "outro_email" ? "m***@example.com" : null,
        expiresAt: new Date(Date.now() + 7 * 24 * HOUR).toISOString(),
        patientPreview: { name: "Criança QA 1", birthDate: "2020-05-03" },
        viewerCanAccept: c !== "cuidador",
        ownerFirstName: c === "cuidador" ? "Ana" : null,
      };
    },

    async listMyChildrenForInvite() {
      await espera(100);
      return criancas(estado.cenario);
    },

    acceptInvite: (input) => recorder.acceptAndRecord(input),

    async listMyClinicLinks() {
      await espera(100);
      return estado.links.map((l) => ({ ...l }));
    },

    async markRevokeNoticeSeen(linkId) {
      estado.links = estado.links.map((l) =>
        l.linkId === linkId ? { ...l, revokeNoticeSeen: true } : l,
      );
    },

    async revokeLinkAsFamily(linkId) {
      await espera();
      if (estado.falharEscrita) return { ok: false };
      estado.links = estado.links.map((l) =>
        l.linkId === linkId
          ? {
              ...l,
              status: "revogado",
              revokedAt: agoraIso(),
              revokedBySide: "familia",
              revokeNoticeSeen: true,
            }
          : l,
      );
      return { ok: true };
    },

    async listMyClinicSessions({ from, to }) {
      await espera(100);
      const ok = ativos();
      return estado.sessions
        .filter((s) => ok.has(s.linkId) && s.startsAt >= from && s.startsAt <= to)
        .map((s) => ({ ...s }));
    },

    confirmSessions: ({ sessionIds }) =>
      escrever(() => {
        const at = agoraIso();
        estado.sessions = estado.sessions.map((s) =>
          sessionIds.includes(s.id)
            ? { ...s, familyConfirmation: "confirmada", familyConfirmedAt: at }
            : s,
        );
        return { ok: true, at };
      }),

    undoConfirmation: (sessionId) =>
      escrever(() => {
        estado.sessions = estado.sessions.map((s) =>
          s.id === sessionId
            ? { ...s, familyConfirmation: "pendente", familyConfirmedAt: null }
            : s,
        );
        return { ok: true, at: agoraIso() };
      }),

    notifyAbsence: (input: NotifyAbsenceInput) =>
      escrever(() => {
        const at = agoraIso();
        estado.sessions = estado.sessions.map((s) =>
          s.id === input.sessionId
            ? { ...s, familyConfirmation: "nao_vai", familyConfirmedAt: at }
            : s,
        );
        return { ok: true, at };
      }),

    setCenario(c) {
      estado.cenario = c;
    },
    setFalharEscrita(v) {
      estado.falharEscrita = v;
    },
    simularClinicaDesfez() {
      estado.links = estado.links.map((l) =>
        l.status === "ativo"
          ? {
              ...l,
              status: "revogado",
              revokedAt: agoraIso(),
              revokedBySide: "clinica",
              revokeNoticeSeen: false,
            }
          : l,
      );
    },
    reset({ conectado = true } = {}) {
      const n = new Date();
      estado.links = conectado ? linksIniciais(n) : [];
      estado.sessions = conectado ? sessoesIniciais(n) : [];
      estado.consentLedger = [];
      estado.falharEscrita = false;
      estado.cenario = "valido";
    },
    consentLedger: () => [...estado.consentLedger],
  };
}
