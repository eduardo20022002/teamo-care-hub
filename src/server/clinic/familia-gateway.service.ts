// ─── Adaptador: telas da família (parte C) -> serviços da parte A + S4 ───────
// As telas de C dependem de FamiliaClinicaGateway (src/lib/familia-clinica/contrato.ts).
// Este módulo (só servidor) devolve exatamente esses tipos, reaproveitando as
// regras de links.service.ts / family.service.ts (vínculo ativo + finalidade
// 'vinculo_clinica' consentida, dono ou cuidador admin, sessão futura etc.).
// Nada de regra nova de acesso aqui: só projeção e tradução de códigos.
import { db, assertChildCareAccess } from "@/server/clinic/access.server";
import {
  acceptLinkInvite,
  ackRevokedNotice,
  maskEmail,
  normalizeEmail,
  revokeLinkByFamily,
  sha256Hex,
} from "@/server/clinic/links.service";
import {
  confirmFamilySessions,
  listFamilyClinicSessions,
  linkPurposeActive,
} from "@/server/clinic/family.service";
import { accessibleChildIds } from "@/server/clinic/access.server";
import { CLINIC_LINK_CONSENT_VERSION } from "@/lib/clinic-link-consent-terms";
import type {
  AcceptLinkInput,
  AcceptLinkResult,
  FamilyAbsenceReason,
  FamilyChildOption,
  FamilyClinicLink as CLink,
  FamilyClinicSession as CSession,
  FamilyLinkInvitePreview,
  WriteResult,
} from "@/lib/familia-clinica/contrato";
import type { AbsenceReason } from "@/types/fatia1";

const TZ = "America/Sao_Paulo";

/** "AAAA-MM-DD" + "HH:MM" no fuso de São Paulo -> ISO UTC. São Paulo não tem horário de verão desde 2019 (UTC-3). */
export function localToIso(date: string, time: string, plusMinutes = 0): string {
  const base = new Date(`${date}T${time.slice(0, 5)}:00-03:00`);
  return new Date(base.getTime() + plusMinutes * 60_000).toISOString();
}

function isoToLocalDate(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(
    new Date(iso),
  );
}

const FAMILY_REASON: Record<FamilyAbsenceReason, AbsenceReason> = {
  crianca_doente: "doenca",
  imprevisto: "imprevisto",
  outro: "outro",
};

async function clinicNames(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const uniq = [...new Set(ids)];
  if (!uniq.length) return out;
  const { data } = await db.from("clinics").select("id, name").in("id", uniq);
  for (const c of (data ?? []) as { id: string; name: string }[]) out.set(c.id, c.name);
  return out;
}

// ── Convite ──────────────────────────────────────────────────────────────────
export async function getInviteForFamily(
  token: string,
  userId: string | null,
  userEmail: string | null,
): Promise<FamilyLinkInvitePreview> {
  const empty: FamilyLinkInvitePreview = {
    state: "nao_encontrado",
    clinicName: "",
    clinicPhone: null,
    clinicEmail: null,
    invitedEmailMasked: "",
    expiresAt: new Date(0).toISOString(),
    patientPreview: null,
    viewerCanAccept: false,
    ownerFirstName: null,
  };
  if (typeof token !== "string" || token.length < 32 || token.length > 128) return empty;
  const { data: inv } = await db
    .from("patient_link_invites")
    .select("id, clinic_id, patient_id, email_normalized, expires_at, used_at, revoked_at")
    .eq("token_sha256", sha256Hex(token))
    .maybeSingle();
  if (!inv) return empty;
  const names = await clinicNames([inv.clinic_id]);
  const base = {
    ...empty,
    clinicName: names.get(inv.clinic_id) ?? "Clínica",
    invitedEmailMasked: maskEmail(inv.email_normalized),
    expiresAt: inv.expires_at as string,
  };
  if (inv.used_at) return { ...base, state: "usado" };
  if (inv.revoked_at) return { ...base, state: "cancelado" };
  if (new Date(inv.expires_at).getTime() <= Date.now()) return { ...base, state: "vencido" };
  if (userId && userEmail && normalizeEmail(userEmail) !== inv.email_normalized) {
    return { ...base, state: "outro_email" };
  }
  // Nome e nascimento do cadastro só para quem pode aceitar (dono logado, e-mail certo).
  const canAccept = !!userId && !!userEmail;
  let patientPreview: FamilyLinkInvitePreview["patientPreview"] = null;
  if (canAccept) {
    const { data: p } = await db
      .from("patient_profiles")
      .select("child_full_name, child_birthdate")
      .eq("id", inv.patient_id)
      .eq("clinic_id", inv.clinic_id)
      .maybeSingle();
    if (p) patientPreview = { name: p.child_full_name as string, birthDate: p.child_birthdate as string };
  }
  return { ...base, state: "valido", patientPreview, viewerCanAccept: canAccept };
}

export async function listChildrenForInvite(token: string, userId: string): Promise<FamilyChildOption[]> {
  const { data: inv } = await db
    .from("patient_link_invites")
    .select("clinic_id")
    .eq("token_sha256", sha256Hex(token))
    .maybeSingle();
  if (!inv) return [];
  // Só crianças de que o usuário é DONO (o cuidador não aceita: UX52-T6-02).
  const { data: kids } = await db.from("children").select("id, name, birth_date").eq("user_id", userId);
  const list = (kids ?? []) as { id: string; name: string; birth_date: string }[];
  if (!list.length) return [];
  const { data: linked } = await db
    .from("patient_child_links")
    .select("child_id")
    .eq("clinic_id", inv.clinic_id)
    .eq("status", "ativo")
    .in("child_id", list.map((k) => k.id));
  const set = new Set(((linked ?? []) as { child_id: string }[]).map((l) => l.child_id));
  return list.map((k) => ({ id: k.id, name: k.name, birthDate: k.birth_date, alreadyLinkedToThisClinic: set.has(k.id) }));
}

export async function acceptInviteForFamily(
  userId: string,
  userEmail: string | null,
  input: AcceptLinkInput,
  verificationMethod: string | null,
  userAgent: string | null,
): Promise<AcceptLinkResult> {
  const res = await acceptLinkInvite(
    userId,
    userEmail,
    {
      token: input.inviteToken,
      childChoice:
        input.child.kind === "existente"
          ? { mode: "existente", childId: input.child.childId }
          : { mode: "criar_do_cadastro" },
      termVersion: input.termVersion,
      termSha256: "0".repeat(64), // o servidor usa o hash do texto do S4 (validateClinicLinkConsent)
      purposes: input.decisions.map((d) => ({
        id: d.purpose === "plano_saude" ? "vinculo_clinica_plano" : "vinculo_clinica",
        granted: d.granted,
      })),
      guardianDeclaration: true,
    },
    verificationMethod,
    userAgent,
  );
  if (res.ok) {
    const { data: child } = await db.from("children").select("name").eq("id", res.data.childId).maybeSingle();
    return { ok: true, childName: (child?.name as string) ?? "", clinicName: res.data.clinicName };
  }
  switch (res.error) {
    case "convite_invalido":
      return { ok: false, code: "INVALID" };
    case "convite_outro_email":
      return { ok: false, code: "OTHER_EMAIL" };
    case "nao_e_dono_da_crianca":
    case "sem_acesso":
      return { ok: false, code: "NOT_CHILD_OWNER" };
    case "crianca_ja_conectada":
      return { ok: false, code: "ALREADY_LINKED" };
    case "dados_invalidos":
      return { ok: false, code: "CONSENT_REQUIRED" };
    default:
      return { ok: false, code: "NETWORK" };
  }
}

// ── Vínculos ─────────────────────────────────────────────────────────────────
export async function listLinksForFamily(userId: string): Promise<CLink[]> {
  const childIds = await accessibleChildIds(userId);
  if (!childIds.length) return [];
  const { data } = await db
    .from("patient_child_links")
    .select("id, clinic_id, child_id, created_at, status, revoked_at, revoked_by_side, term_version, family_notified_at")
    .in("child_id", childIds)
    .order("created_at", { ascending: false });
  const rows = (data ?? []) as {
    id: string; clinic_id: string; child_id: string; created_at: string; status: "ativo" | "revogado";
    revoked_at: string | null; revoked_by_side: "familia" | "clinica" | null; term_version: string;
    family_notified_at: string | null;
  }[];
  // Revogados: só o aviso ainda não visto (o histórico antigo não volta para a tela).
  const visible = rows.filter((r) => r.status === "ativo" || (r.revoked_by_side === "clinica" && !r.family_notified_at));
  // Ativo sem a finalidade consentida (ex.: registro anterior ao S4) não aparece como conectado.
  const purpose = await Promise.all(visible.map((r) => (r.status === "ativo" ? linkPurposeActive(r.id) : Promise.resolve(true))));
  const shown = visible.filter((_, i) => purpose[i]);
  const [names, kids] = await Promise.all([
    clinicNames(shown.map((r) => r.clinic_id)),
    db.from("children").select("id, name").in("id", shown.map((r) => r.child_id)),
  ]);
  const kidName = new Map(((kids.data ?? []) as { id: string; name: string }[]).map((k) => [k.id, k.name]));
  return shown.map((r) => ({
    linkId: r.id,
    clinicName: names.get(r.clinic_id) ?? "Clínica",
    clinicPhone: null,
    childId: r.child_id,
    childName: kidName.get(r.child_id) ?? "",
    linkedAt: r.created_at,
    status: r.status,
    revokedAt: r.revoked_at,
    revokedBySide: r.revoked_by_side,
    termVersion: r.term_version ?? CLINIC_LINK_CONSENT_VERSION,
    revokeNoticeSeen: r.status === "ativo" || !!r.family_notified_at,
  }));
}

export async function markRevokeNoticeSeenForFamily(userId: string, linkId: string): Promise<void> {
  await ackRevokedNotice(userId, linkId);
}

export async function revokeLinkForFamily(userId: string, linkId: string): Promise<{ ok: boolean }> {
  const r = await revokeLinkByFamily(userId, { linkId, reasonText: null });
  return { ok: r.ok };
}

// ── Sessões ──────────────────────────────────────────────────────────────────
export async function listSessionsForFamily(userId: string, range: { from: string; to: string }): Promise<CSession[]> {
  const from = /^\d{4}-\d{2}-\d{2}$/.test(range.from) ? range.from : isoToLocalDate(range.from);
  const to = /^\d{4}-\d{2}-\d{2}$/.test(range.to) ? range.to : isoToLocalDate(range.to);
  const res = await listFamilyClinicSessions(userId, { from, to });
  if (!res.ok || !res.data.length) return [];
  const sessions = res.data;
  const ids = sessions.map((s) => s.id);
  const { data: extra } = await db
    .from("clinic_sessions")
    .select("id, clinic_id, patient_id, family_confirmed_at, status")
    .in("id", ids);
  const ex = new Map(((extra ?? []) as { id: string; clinic_id: string; patient_id: string; family_confirmed_at: string | null }[]).map((e) => [e.id, e]));
  const clinicIds = [...new Set([...ex.values()].map((e) => e.clinic_id))];
  const [{ data: links }, { data: kids }, { data: policies }, { data: repl }] = await Promise.all([
    db.from("patient_child_links").select("id, child_id, clinic_id, patient_id").eq("status", "ativo").in("child_id", [...new Set(sessions.map((s) => s.childId))]),
    db.from("children").select("id, name").in("id", [...new Set(sessions.map((s) => s.childId))]),
    db.from("clinic_attendance_policies").select("clinic_id, version, min_notice_hours").in("clinic_id", clinicIds),
    db.from("clinic_sessions").select("replacement_of_session_id").in("replacement_of_session_id", ids),
  ]);
  const linkOf = new Map<string, string>();
  for (const l of (links ?? []) as { id: string; child_id: string; clinic_id: string; patient_id: string }[]) {
    linkOf.set(`${l.child_id}:${l.patient_id}`, l.id);
  }
  const kidName = new Map(((kids ?? []) as { id: string; name: string }[]).map((k) => [k.id, k.name]));
  const notice = new Map<string, { v: number; h: number }>();
  for (const p of (policies ?? []) as { clinic_id: string; version: number; min_notice_hours: number }[]) {
    const cur = notice.get(p.clinic_id);
    if (!cur || p.version > cur.v) notice.set(p.clinic_id, { v: p.version, h: p.min_notice_hours });
  }
  const replaced = new Set(((repl ?? []) as { replacement_of_session_id: string }[]).map((r) => r.replacement_of_session_id));
  return sessions.map((s) => {
    const e = ex.get(s.id);
    return {
      id: s.id,
      linkId: e ? linkOf.get(`${s.childId}:${e.patient_id}`) ?? "" : "",
      clinicName: s.clinicName,
      clinicPhone: null,
      childName: kidName.get(s.childId) ?? "",
      specialty: (s.specialty ?? "outra") as CSession["specialty"],
      professionalFirstName: s.professionalFirstName || null,
      location: s.location,
      roomName: s.roomName,
      startsAt: localToIso(s.date, s.startTime),
      endsAt: localToIso(s.date, s.startTime, s.durationMinutes ?? 50),
      status: s.isReplacement && s.status === "agendada" ? "reposicao" : s.status,
      familyConfirmation: s.familyConfirmation,
      familyConfirmedAt: e?.family_confirmed_at ?? null,
      minNoticeHours: e ? notice.get(e.clinic_id)?.h ?? 24 : 24,
      replacementPlanned: replaced.has(s.id),
    } satisfies CSession;
  });
}

function writeFail(error: string): WriteResult {
  if (error === "nao_encontrado" || error === "sem_acesso") return { ok: false, code: "NOT_FOUND" };
  if (error === "dados_invalidos") return { ok: false, code: "PAST" };
  return { ok: false, code: "NETWORK" };
}

export async function confirmSessionsForFamily(userId: string, sessionIds: string[]): Promise<WriteResult> {
  const r = await confirmFamilySessions(userId, { sessionIds, answer: "confirmada", note: null });
  return r.ok ? { ok: true, at: new Date().toISOString() } : writeFail(r.error);
}

export async function notifyAbsenceForFamily(
  userId: string,
  input: { sessionId: string; reason: FamilyAbsenceReason | null; note: string | null },
): Promise<WriteResult> {
  const r = await confirmFamilySessions(userId, {
    sessionIds: [input.sessionId],
    answer: "nao_vai",
    absenceReason: FAMILY_REASON[input.reason ?? "outro"] as "doenca" | "imprevisto" | "outro",
    note: input.note ? input.note.slice(0, 200) : null,
  });
  return r.ok ? { ok: true, at: new Date().toISOString() } : writeFail(r.error);
}

/** "Mudar": volta a confirmação para pendente, com as mesmas regras da confirmação. */
export async function undoConfirmationForFamily(userId: string, sessionId: string): Promise<WriteResult> {
  const { data: s } = await db.from("clinic_sessions").select("id, session_date").eq("id", sessionId).maybeSingle();
  if (!s) return { ok: false, code: "NOT_FOUND" };
  const visible = await listFamilyClinicSessions(userId, { from: s.session_date, to: s.session_date });
  const row = visible.ok ? visible.data.find((x) => x.id === sessionId) : undefined;
  if (!row) return { ok: false, code: "NOT_FOUND" };
  try {
    await assertChildCareAccess(row.childId, userId, "admin");
  } catch {
    return { ok: false, code: "NOT_FOUND" };
  }
  if (!row.canChangeConfirmation) return { ok: false, code: "PAST" };
  const patch: Record<string, unknown> = { family_confirmation: "pendente", family_confirmed_at: null, family_note: null };
  if (row.familyConfirmation === "nao_vai") {
    // Limpa só o aviso que a própria família deu.
    patch.absence_notified_by = null;
    patch.absence_notified_at = null;
    patch.absence_reason_code = null;
  }
  const { error } = await db.from("clinic_sessions").update(patch).eq("id", sessionId).eq("status", "agendada");
  return error ? { ok: false, code: "NETWORK" } : { ok: true, at: new Date().toISOString() };
}
