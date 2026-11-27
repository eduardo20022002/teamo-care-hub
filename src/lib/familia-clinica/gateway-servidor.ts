// R4-C2: gateway da família ligado ao backend real (ServerFns da parte A, que
// gravam pelas funções de consentimento do S4: accept_patient_link_invite,
// revoke_patient_link e clinic_link_purpose_active, sem IP).
//
// Este arquivo é puro: recebe as chamadas por injeção (`ChamadasServidor`),
// para os testes unitários rodarem sem rede. A ligação com as ServerFns fica em
// `gateway-servidor-fns.ts`. As telas não mudam: só dependem do contrato.
import type {
  FamilyClinicLink as LinkA,
  FamilyClinicSession as SessaoA,
  FamilyInviteView,
  Result,
} from "@/types/fatia1";
import type {
  AcceptLinkInput,
  AcceptLinkResult,
  FamiliaClinicaGateway,
  FamilyChildOption,
  FamilyClinicLink,
  FamilyClinicSession,
  FamilyLinkInvitePreview,
  WriteResult,
} from "./contrato";
import { FAMILY_REASON_TO_ABSENCE_CODE } from "./contrato";

type AbsenceCode =
  "doenca" | "consulta_medica" | "compromisso_familiar" | "imprevisto" | "transporte" | "outro";

export interface ChamadasServidor {
  verConvite(token: string): Promise<Result<FamilyInviteView>>;
  aceitar(input: {
    token: string;
    childChoice: { mode: "existente"; childId: string } | { mode: "criar_do_cadastro" };
    termVersion: string;
    termSha256: string;
    purposes: { id: "vinculo_clinica"; granted: boolean }[];
    guardianDeclaration: true;
  }): Promise<Result<LinkA>>;
  listarVinculos(): Promise<Result<LinkA[]>>;
  desfazerVinculo(linkId: string): Promise<Result<void>>;
  marcarAvisoVisto(linkId: string): Promise<Result<void>>;
  listarSessoes(input: { from: string; to: string }): Promise<Result<SessaoA[]>>;
  responder(input: {
    sessionIds: string[];
    answer: "confirmada" | "nao_vai" | "pendente";
    absenceReason?: AbsenceCode;
    note?: string | null;
  }): Promise<Result<SessaoA[]>>;
}

// ── Datas: o banco guarda data e hora locais da clínica (America/Sao_Paulo) ──
const SP_OFFSET = "-03:00"; // sem horário de verão desde 2019

/** "2026-12-04" + "09:00" (hora local de SP) -> ISO UTC. */
export function isoDeDataHoraLocal(date: string, hhmm: string): string {
  return new Date(`${date}T${hhmm.slice(0, 5)}:00${SP_OFFSET}`).toISOString();
}

const fmtDia = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
/** ISO -> "AAAA-MM-DD" no fuso de SP (nunca toISOString().slice). */
export function dataLocalDeIso(iso: string): string {
  return fmtDia.format(new Date(iso));
}

// ── Convite ───────────────────────────────────────────────────────────────
export function mapearConvite(v: FamilyInviteView): FamilyLinkInvitePreview {
  return {
    state: v.state,
    clinicName: v.clinicName,
    clinicPhone: null, // o cadastro da clínica ainda não tem telefone (fatia 1)
    clinicEmail: null,
    invitedEmailMasked: v.inviteEmailMasked,
    viewerEmailMasked: v.viewerEmailMasked,
    expiresAt: v.expiresAt ?? new Date(0).toISOString(),
    patientPreview: v.patientPreview
      ? { name: v.patientPreview.name, birthDate: v.patientPreview.birthdate }
      : null,
    viewerCanAccept: v.viewerCanAccept,
    ownerFirstName: null,
    term: v.term ? { version: v.term.version, sha256: v.term.sha256 } : null,
  };
}

export function mapearCriancas(v: FamilyInviteView): FamilyChildOption[] {
  return v.children.map((c) => ({
    id: c.id,
    name: c.name,
    birthDate: c.birthdate,
    alreadyLinkedToThisClinic: c.alreadyLinked,
  }));
}

export function mapearErroAceite(code: string): Extract<AcceptLinkResult, { ok: false }>["code"] {
  switch (code) {
    case "convite_invalido":
      return "INVALID";
    case "convite_outro_email":
      return "OTHER_EMAIL";
    case "nao_e_dono_da_crianca":
    case "sem_acesso":
      return "NOT_CHILD_OWNER";
    case "crianca_ja_conectada":
      return "ALREADY_LINKED";
    case "dados_invalidos":
      return "CONSENT_REQUIRED";
    default:
      return "NETWORK";
  }
}

// ── Sessões ───────────────────────────────────────────────────────────────
export function mapearSessao(s: SessaoA, childName: string): FamilyClinicSession {
  const startsAt = isoDeDataHoraLocal(s.date, s.startTime);
  const dur = s.durationMinutes ?? 50;
  return {
    id: s.id,
    linkId: s.linkId,
    clinicName: s.clinicName,
    clinicPhone: null,
    childName,
    specialty: s.specialty ?? "outra",
    professionalFirstName: s.professionalFirstName || null,
    location: s.location,
    roomName: s.roomName,
    startsAt,
    endsAt: new Date(new Date(startsAt).getTime() + dur * 60_000).toISOString(),
    status: s.isReplacement && s.status === "agendada" ? "reposicao" : s.status,
    familyConfirmation: s.familyConfirmation,
    familyConfirmedAt: null,
    minNoticeHours: s.minNoticeHours,
    replacementPlanned: false,
  };
}

export function mapearVinculo(l: LinkA): FamilyClinicLink {
  return {
    linkId: l.linkId,
    clinicName: l.clinicName,
    clinicPhone: null,
    childId: l.childId,
    childName: l.childName,
    linkedAt: l.connectedAt,
    status: l.revokedNotice ? "revogado" : "ativo",
    revokedAt: l.revokedNotice?.at ?? null,
    revokedBySide: l.revokedNotice?.by ?? null,
    termVersion: l.termVersion,
    revokeNoticeSeen: false,
  };
}

function escrita(r: Result<unknown>): WriteResult {
  if (r.ok) return { ok: true, at: new Date().toISOString() };
  if (r.error === "nao_encontrado") return { ok: false, code: "NOT_FOUND" };
  if (r.error === "dados_invalidos") return { ok: false, code: "PAST" };
  return { ok: false, code: "NETWORK" };
}

export function criarGatewayServidor(c: ChamadasServidor): FamiliaClinicaGateway {
  // A visão do convite traz as crianças; guardada para o passo 2 (sem 2ª chamada).
  const convites = new Map<string, FamilyInviteView>();

  async function convite(token: string): Promise<FamilyInviteView> {
    const r = await c.verConvite(token);
    if (!r.ok) throw new Error(r.error);
    convites.set(token, r.data);
    return r.data;
  }

  async function nomesDasCriancas(): Promise<Map<string, string>> {
    const r = await c.listarVinculos();
    const m = new Map<string, string>();
    if (r.ok) for (const l of r.data) m.set(l.childId, l.childName);
    return m;
  }

  return {
    kind: "servidor",

    async getInvite(token) {
      return mapearConvite(await convite(token));
    },

    async listMyChildrenForInvite(token) {
      const v = convites.get(token) ?? (await convite(token));
      return mapearCriancas(v);
    },

    async acceptInvite(input: AcceptLinkInput): Promise<AcceptLinkResult> {
      const v = convites.get(input.inviteToken) ?? (await convite(input.inviteToken));
      const termSha256 = input.termSha256 ?? v.term?.sha256;
      const termVersion = v.term?.version ?? input.termVersion;
      if (!termSha256) return { ok: false, code: "INVALID" };
      // Só as caixas marcadas viram registro (UX52-T6-01). Na fatia 1, só a 1.
      const purposes = input.decisions
        .filter((d) => d.purpose === "vinculo_clinica" && d.granted)
        .map(() => ({ id: "vinculo_clinica" as const, granted: true }));
      if (!purposes.length) return { ok: false, code: "CONSENT_REQUIRED" };
      let r: Result<LinkA>;
      try {
        r = await c.aceitar({
          token: input.inviteToken,
          childChoice:
            input.child.kind === "existente"
              ? { mode: "existente", childId: input.child.childId }
              : { mode: "criar_do_cadastro" },
          termVersion,
          termSha256,
          purposes,
          guardianDeclaration: true,
        });
      } catch {
        return { ok: false, code: "NETWORK" };
      }
      if (!r.ok) return { ok: false, code: mapearErroAceite(r.error) };
      convites.delete(input.inviteToken);
      return { ok: true, childName: r.data.childName, clinicName: r.data.clinicName };
    },

    async listMyClinicLinks() {
      const r = await c.listarVinculos();
      if (!r.ok) throw new Error(r.error);
      return r.data.map(mapearVinculo);
    },

    async markRevokeNoticeSeen(linkId) {
      await c.marcarAvisoVisto(linkId);
    },

    async revokeLinkAsFamily(linkId) {
      const r = await c.desfazerVinculo(linkId);
      return { ok: r.ok };
    },

    async listMyClinicSessions(range) {
      const [r, nomes] = await Promise.all([
        c.listarSessoes({ from: dataLocalDeIso(range.from), to: dataLocalDeIso(range.to) }),
        nomesDasCriancas(),
      ]);
      if (!r.ok) throw new Error(r.error);
      return r.data.map((s) => mapearSessao(s, nomes.get(s.childId) ?? ""));
    },

    async confirmSessions({ sessionIds }) {
      try {
        return escrita(await c.responder({ sessionIds, answer: "confirmada" }));
      } catch {
        return { ok: false, code: "NETWORK" };
      }
    },

    async undoConfirmation(sessionId) {
      try {
        return escrita(await c.responder({ sessionIds: [sessionId], answer: "pendente" }));
      } catch {
        return { ok: false, code: "NETWORK" };
      }
    },

    async notifyAbsence(input) {
      try {
        return escrita(
          await c.responder({
            sessionIds: [input.sessionId],
            answer: "nao_vai",
            absenceReason: (input.reason
              ? FAMILY_REASON_TO_ABSENCE_CODE[input.reason]
              : "outro") as AbsenceCode,
            note: input.note,
          }),
        );
      } catch {
        return { ok: false, code: "NETWORK" };
      }
    },
  };
}
