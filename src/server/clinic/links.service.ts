// ─── Vínculo paciente da clínica <-> criança da família (fatia 1 · A) ────────
// Server-only. Chamado pelas ServerFns de clinic-links.functions.ts e
// family-clinic.functions.ts. Regras:
//  - token do convite: 32 bytes aleatórios (base64url); o banco guarda só o
//    SHA-256 hex. O token cru existe só na resposta de createLinkInvite e nunca
//    vai a log nem ao banco;
//  - aceite e revogação passam pelas RPCs accept_patient_link_invite e
//    revoke_patient_link (gravam o livro de consentimento na mesma transação);
//  - auditoria só com IDs e códigos.
import { createHash, randomBytes } from "node:crypto";
import {
  AccessError,
  accessibleChildIds,
  assertChildOwner,
  assertClinicRole,
  db,
  fail,
  logClinicEvent,
  ok,
  run,
} from "@/server/clinic/access.server";
import {
  acceptLinkInviteInput,
  cancelLinkInviteInput,
  createLinkInviteInput,
  revokeLinkByClinicInput,
  revokeLinkByFamilyInput,
  type ClinicRole,
  type CreatedLinkInvite,
  type FamilyClinicLink,
  type LinkConsentPurpose,
  type LinkInvitePreview,
  type Result,
} from "@/types/fatia1";
import type { z } from "zod";

/** Quem cria/cancela convite. Decisão pendente do Atlas: pode incluir "receptionist". */
export const INVITE_ROLES: readonly ClinicRole[] = ["coordinator"];
/** Quem desfaz a conexão pela clínica (a RPC também exige coordinator). */
export const REVOKE_ROLES: readonly ClinicRole[] = ["coordinator"];

export const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const LINK_TERM_KIND = "vinculo_clinica";

const PURPOSE_LABELS: Record<LinkConsentPurpose, string> = {
  vinculo_clinica:
    "Conectar a conta da família à clínica para ver agenda, confirmar presença e receber recados",
  ver_convenio_familia:
    "Ver as informações do plano de saúde (autorizações e saldo de sessões) no app",
};
const PURPOSE_REQUIRED: Record<LinkConsentPurpose, boolean> = {
  vinculo_clinica: true,
  ver_convenio_familia: false,
};

// ─── Utilitários ─────────────────────────────────────────────────────────────
export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function newInviteToken(): string {
  return randomBytes(32).toString("base64url");
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** "ana@example.com" -> "an***@example.com". */
export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!domain) return "***";
  const keep = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${keep}***@${domain}`;
}

function firstName(full: string | null | undefined): string {
  return (full ?? "").trim().split(/\s+/)[0] ?? "";
}

function baseUrl(): string {
  const raw = process.env.APP_BASE_URL || process.env.SITE_URL || "";
  return raw.replace(/\/+$/, "");
}

async function clinicName(clinicId: string): Promise<string> {
  const { data } = await db.from("clinics").select("name").eq("id", clinicId).maybeSingle();
  return (data?.name as string | undefined) ?? "Clínica";
}

async function loadPatient(clinicId: string, patientId: string) {
  const { data, error } = await db
    .from("patient_profiles")
    .select("id, clinic_id, child_full_name, child_birthdate, archived_at")
    .eq("id", patientId)
    .eq("clinic_id", clinicId)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new AccessError("nao_encontrado", "Paciente não encontrado.");
  return data as {
    id: string;
    clinic_id: string;
    child_full_name: string;
    child_birthdate: string;
    archived_at: string | null;
  };
}

interface InviteRow {
  id: string;
  clinic_id: string;
  patient_id: string;
  guardian_id: string | null;
  email_normalized: string;
  expires_at: string;
  used_at: string | null;
  revoked_at: string | null;
}

/** Convite aberto e dentro do prazo pelo token cru; senão convite_invalido. */
async function loadValidInvite(token: string): Promise<InviteRow> {
  const { data, error } = await db
    .from("patient_link_invites")
    .select(
      "id, clinic_id, patient_id, guardian_id, email_normalized, expires_at, used_at, revoked_at",
    )
    .eq("token_sha256", sha256Hex(token))
    .maybeSingle();
  if (error) throw error;
  const inv = data as InviteRow | null;
  if (!inv || inv.used_at || inv.revoked_at || new Date(inv.expires_at).getTime() <= Date.now()) {
    throw new AccessError(
      "convite_invalido",
      "Este convite não vale mais. Peça um novo convite à clínica.",
    );
  }
  return inv;
}

async function currentLinkTerm(): Promise<{ kind: string; version: string; sha256: string }> {
  const { data, error } = await db
    .from("consent_terms")
    .select("kind, version, text_sha256, published_at")
    .eq("kind", LINK_TERM_KIND)
    .is("retired_at", null)
    .order("published_at", { ascending: false })
    .limit(1);
  if (error) throw error;
  const t = (data ?? [])[0] as { kind: string; version: string; text_sha256: string } | undefined;
  if (!t)
    throw new AccessError(
      "erro_interno",
      "O termo de conexão ainda não está disponível. Tente mais tarde.",
    );
  return { kind: t.kind, version: t.version, sha256: t.text_sha256 };
}

function rpcMessage(err: { message?: string } | null | undefined): string {
  return err?.message ?? "";
}

// ─── Clínica: convite ────────────────────────────────────────────────────────
export function createLinkInvite(
  userId: string,
  input: z.infer<typeof createLinkInviteInput>,
): Promise<Result<CreatedLinkInvite>> {
  return run(async () => {
    await assertClinicRole(input.clinicId, userId, INVITE_ROLES);
    const patient = await loadPatient(input.clinicId, input.patientId);
    if (patient.archived_at) return fail("dados_invalidos", "Este paciente está arquivado.");

    const { data: g } = await db
      .from("patient_guardians")
      .select("id, email, archived_at")
      .eq("id", input.guardianId)
      .eq("patient_id", input.patientId)
      .eq("clinic_id", input.clinicId)
      .maybeSingle();
    if (!g || g.archived_at) return fail("nao_encontrado", "Responsável não encontrado.");
    const email = typeof g.email === "string" ? normalizeEmail(g.email) : "";
    if (!email)
      return fail("dados_invalidos", "Cadastre o e-mail do responsável antes de convidar.");

    const { data: active } = await db
      .from("patient_child_links")
      .select("id")
      .eq("patient_id", input.patientId)
      .eq("status", "ativo")
      .limit(1);
    if ((active ?? []).length > 0)
      return fail("crianca_ja_conectada", "A família deste paciente já está conectada.");

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    // Um convite aberto por paciente (patient_link_invites_open_uq): cancela o anterior.
    const { data: cancelled, error: cErr } = await db
      .from("patient_link_invites")
      .update({ revoked_at: nowIso })
      .eq("patient_id", input.patientId)
      .eq("clinic_id", input.clinicId)
      .is("used_at", null)
      .is("revoked_at", null)
      .select("id");
    if (cErr) throw cErr;

    const token = newInviteToken();
    const expiresAt = new Date(nowMs + INVITE_TTL_MS).toISOString();
    const { data: inv, error } = await db
      .from("patient_link_invites")
      .insert({
        clinic_id: input.clinicId,
        patient_id: input.patientId,
        guardian_id: input.guardianId,
        email_normalized: email,
        token_sha256: sha256Hex(token),
        expires_at: expiresAt,
        created_by: userId,
        created_at: nowIso, // expires_at <= created_at + 7 dias (CHECK)
      })
      .select("id")
      .single();
    if (error) {
      if (error.code === "23505")
        return fail("erro_interno", "Outro convite acabou de ser criado. Atualize a tela.");
      throw error;
    }

    await logClinicEvent(userId, "clinic_link_invite_created", {
      clinic_id: input.clinicId,
      patient_id: input.patientId,
      guardian_id: input.guardianId,
      invite_id: inv.id as string,
      cancelled_previous: (cancelled ?? []).length,
    });
    return ok({ url: `${baseUrl()}/conectar-clinica/${token}`, expiresAt, email });
  });
}

export function cancelLinkInvite(
  userId: string,
  input: z.infer<typeof cancelLinkInviteInput>,
): Promise<Result<void>> {
  return run(async () => {
    await assertClinicRole(input.clinicId, userId, INVITE_ROLES);
    await loadPatient(input.clinicId, input.patientId);
    const { data, error } = await db
      .from("patient_link_invites")
      .update({ revoked_at: new Date().toISOString() })
      .eq("patient_id", input.patientId)
      .eq("clinic_id", input.clinicId)
      .is("used_at", null)
      .is("revoked_at", null)
      .select("id");
    if (error) throw error;
    // Idempotente: sem convite aberto, nada a fazer.
    for (const row of (data ?? []) as { id: string }[]) {
      await logClinicEvent(userId, "clinic_link_invite_cancelled", {
        clinic_id: input.clinicId,
        patient_id: input.patientId,
        invite_id: row.id,
      });
    }
    return ok(undefined);
  });
}

export function revokeLinkByClinic(
  userId: string,
  input: z.infer<typeof revokeLinkByClinicInput>,
): Promise<Result<void>> {
  return run(async () => {
    await assertClinicRole(input.clinicId, userId, REVOKE_ROLES);
    await loadPatient(input.clinicId, input.patientId);
    if (input.reason === "outro" && !input.reasonText)
      return fail("motivo_obrigatorio", "Conte o motivo.");

    const { data: link } = await db
      .from("patient_child_links")
      .select("id, child_id")
      .eq("patient_id", input.patientId)
      .eq("clinic_id", input.clinicId)
      .eq("status", "ativo")
      .maybeSingle();
    if (!link) return fail("vinculo_inativo", "A família deste paciente não está conectada.");

    const { error } = await db.rpc("revoke_patient_link", {
      p_link_id: link.id,
      p_actor_user_id: userId,
      p_reason: input.reasonText || input.reason,
      p_term_sha256: null,
    });
    if (error) {
      const m = rpcMessage(error);
      if (m.includes("LINK_NOT_ACTIVE"))
        return fail("vinculo_inativo", "A conexão já foi desfeita.");
      if (m.includes("LINK_REVOKE_FORBIDDEN"))
        return fail("sem_acesso", "Seu papel na clínica não permite esta ação.");
      throw error;
    }
    const { error: uErr } = await db
      .from("patient_child_links")
      .update({ revoke_reason_code: input.reason })
      .eq("id", link.id);
    if (uErr)
      console.error("[clinic] falha ao gravar motivo da revogação", uErr.code ?? "sem_codigo");

    await logClinicEvent(userId, "clinic_link_revoked_by_clinic", {
      clinic_id: input.clinicId,
      patient_id: input.patientId,
      link_id: link.id as string,
      reason_code: input.reason,
    });
    return ok(undefined);
  });
}

// ─── Família: convite ────────────────────────────────────────────────────────
export function getLinkInvitePreview(
  token: string,
  userId: string | null,
): Promise<Result<LinkInvitePreview>> {
  return run(async () => {
    if (typeof token !== "string" || token.length < 32 || token.length > 128) {
      return fail(
        "convite_invalido",
        "Este convite não vale mais. Peça um novo convite à clínica.",
      );
    }
    const inv = await loadValidInvite(token);
    const [name, patient, term] = await Promise.all([
      clinicName(inv.clinic_id),
      loadPatient(inv.clinic_id, inv.patient_id),
      currentLinkTerm(),
    ]);

    let eligibleChildren: LinkInvitePreview["eligibleChildren"] = [];
    if (userId) {
      const { data: kids } = await db
        .from("children")
        .select("id, name, birth_date")
        .eq("user_id", userId)
        .order("created_at", { ascending: true });
      const ids = ((kids ?? []) as { id: string }[]).map((k) => k.id);
      // Criança já conectada a esta clínica não pode receber outro vínculo ativo.
      let linked = new Set<string>();
      if (ids.length) {
        const { data: l } = await db
          .from("patient_child_links")
          .select("child_id")
          .eq("clinic_id", inv.clinic_id)
          .eq("status", "ativo")
          .in("child_id", ids);
        linked = new Set(((l ?? []) as { child_id: string }[]).map((x) => x.child_id));
      }
      eligibleChildren = ((kids ?? []) as { id: string; name: string; birth_date: string }[])
        .filter((k) => !linked.has(k.id))
        .map((k) => ({ id: k.id, name: k.name, birthdate: k.birth_date }));
    }

    return ok({
      clinicName: name,
      patientFirstName: firstName(patient.child_full_name),
      inviteEmailMasked: maskEmail(inv.email_normalized),
      expiresAt: inv.expires_at,
      term: {
        kind: term.kind,
        version: term.version,
        sha256: term.sha256,
        title: "Conexão com a clínica (rascunho de teste)",
        bodyMarkdown:
          "**Atenção: este texto é um rascunho de teste, sem validade jurídica.** O termo definitivo ainda será aprovado.\n\n" +
          `Ao aceitar, a conta da família fica conectada a **${name}**. A clínica passa a mostrar no app a agenda da criança, ` +
          "pedidos de confirmação de presença e recados das sessões. Notas internas, valores e dados de outras crianças nunca aparecem.\n\n" +
          "Você pode desfazer a conexão quando quiser, no app.",
        purposes: (Object.keys(PURPOSE_LABELS) as LinkConsentPurpose[]).map((id) => ({
          id,
          label: PURPOSE_LABELS[id],
          required: PURPOSE_REQUIRED[id],
        })),
      },
      eligibleChildren,
    });
  });
}

export function acceptLinkInvite(
  userId: string,
  userEmail: string | null,
  input: z.infer<typeof acceptLinkInviteInput>,
  ipHash: string | null,
  userAgent: string | null,
): Promise<Result<FamilyClinicLink>> {
  return run(async () => {
    const linkGranted = input.purposes.some((p) => p.id === "vinculo_clinica" && p.granted);
    if (!linkGranted)
      return fail("dados_invalidos", "Para conectar, é preciso aceitar a conexão com a clínica.");
    if (!userEmail)
      return fail("convite_outro_email", "Entre com a conta do e-mail que recebeu o convite.");

    // Confere convite e e-mail ANTES de criar qualquer criança (a RPC confere de novo).
    const inv = await loadValidInvite(input.token);
    if (normalizeEmail(userEmail) !== inv.email_normalized) {
      return fail(
        "convite_outro_email",
        "Este convite foi enviado para outro e-mail. Entre com a conta desse e-mail.",
      );
    }

    let childId: string;
    let createdChildId: string | null = null;
    if (input.childChoice.mode === "existente") {
      childId = input.childChoice.childId;
      await assertChildOwner(childId, userId);
    } else {
      const patient = await loadPatient(inv.clinic_id, inv.patient_id);
      // ATENÇÃO (produção): com a migração 20261127020100 aplicada, o insert
      // direto de criança 'parent' é barrado; este passo precisará usar a RPC
      // create_child_with_parental_consent (com o termo de consentimento parental).
      const { data: child, error: cErr } = await db
        .from("children")
        .insert({
          user_id: userId,
          name: patient.child_full_name,
          birth_date: patient.child_birthdate,
          created_by_type: "parent",
        })
        .select("id")
        .single();
      if (cErr) throw cErr;
      childId = child.id as string;
      createdChildId = childId;
    }

    const { data: linkId, error } = await db.rpc("accept_patient_link_invite", {
      p_token_sha256: sha256Hex(input.token),
      p_user_id: userId,
      p_user_email: userEmail,
      p_child_id: childId,
      p_term_kind: LINK_TERM_KIND,
      p_term_version: input.termVersion,
      p_term_sha256: input.termSha256,
      p_ip_hash: ipHash,
      p_user_agent: userAgent ? userAgent.slice(0, 300) : null,
    });
    if (error) {
      if (createdChildId)
        await db.from("children").delete().eq("id", createdChildId).eq("user_id", userId);
      const m = rpcMessage(error);
      if (m.includes("LINK_INVITE_INVALID"))
        return fail(
          "convite_invalido",
          "Este convite não vale mais. Peça um novo convite à clínica.",
        );
      if (m.includes("LINK_INVITE_OTHER_EMAIL"))
        return fail(
          "convite_outro_email",
          "Este convite foi enviado para outro e-mail. Entre com a conta desse e-mail.",
        );
      if (m.includes("LINK_NOT_CHILD_OWNER"))
        return fail("nao_e_dono_da_crianca", "Só quem cadastrou a criança pode conectá-la.");
      if (m.includes("CONSENT_TERM_INVALID"))
        return fail(
          "dados_invalidos",
          "O termo foi atualizado. Recarregue a página e leia de novo.",
        );
      if (error.code === "23505")
        return fail("crianca_ja_conectada", "Esta criança já está conectada a esta clínica.");
      throw error;
    }

    const { data: link } = await db
      .from("patient_child_links")
      .select("id, created_at")
      .eq("id", linkId)
      .single();
    await logClinicEvent(userId, "clinic_link_accepted", {
      clinic_id: inv.clinic_id,
      patient_id: inv.patient_id,
      invite_id: inv.id,
      link_id: linkId as string,
      child_id: childId,
      child_created: !!createdChildId,
      purpose_ver_convenio_familia: input.purposes.some(
        (p) => p.id === "ver_convenio_familia" && p.granted,
      ),
    });
    return ok({
      linkId: linkId as string,
      childId,
      clinicName: await clinicName(inv.clinic_id),
      connectedAt: (link?.created_at as string) ?? new Date().toISOString(),
      revokedNotice: null,
    });
  });
}

// ─── Família: vínculos ───────────────────────────────────────────────────────
export function listFamilyClinicLinks(userId: string): Promise<Result<FamilyClinicLink[]>> {
  return run(async () => {
    const childIds = await accessibleChildIds(userId);
    if (!childIds.length) return ok([]);
    const { data, error } = await db
      .from("patient_child_links")
      .select(
        "id, clinic_id, child_id, status, created_at, revoked_at, revoked_by_side, family_notified_at",
      )
      .in("child_id", childIds)
      .order("created_at", { ascending: false });
    if (error) throw error;
    type Row = {
      id: string;
      clinic_id: string;
      child_id: string;
      status: string;
      created_at: string;
      revoked_at: string | null;
      revoked_by_side: "familia" | "clinica" | null;
      family_notified_at: string | null;
    };
    const rows = ((data ?? []) as Row[]).filter(
      (r) =>
        r.status === "ativo" ||
        (r.revoked_by_side === "clinica" && !r.family_notified_at && !!r.revoked_at),
    );
    const names = new Map<string, string>();
    for (const cid of new Set(rows.map((r) => r.clinic_id))) names.set(cid, await clinicName(cid));
    return ok(
      rows.map((r) => ({
        linkId: r.id,
        childId: r.child_id,
        clinicName: names.get(r.clinic_id) ?? "Clínica",
        connectedAt: r.created_at,
        revokedNotice:
          r.status === "ativo" ? null : { at: r.revoked_at as string, by: "clinica" as const },
      })),
    );
  });
}

export function revokeLinkByFamily(
  userId: string,
  input: z.infer<typeof revokeLinkByFamilyInput>,
): Promise<Result<void>> {
  return run(async () => {
    const { data: link } = await db
      .from("patient_child_links")
      .select("id, clinic_id, patient_id, child_id, status")
      .eq("id", input.linkId)
      .maybeSingle();
    if (!link) return fail("nao_encontrado", "Conexão não encontrada.");
    const visible = (await accessibleChildIds(userId)).includes(link.child_id as string);
    if (!visible) return fail("nao_encontrado", "Conexão não encontrada.");
    await assertChildOwner(link.child_id as string, userId);
    if (link.status !== "ativo") return fail("vinculo_inativo", "A conexão já foi desfeita.");

    const { error } = await db.rpc("revoke_patient_link", {
      p_link_id: link.id,
      p_actor_user_id: userId,
      p_reason: input.reasonText || "pedido_familia",
      p_term_sha256: null,
    });
    if (error) {
      const m = rpcMessage(error);
      if (m.includes("LINK_NOT_ACTIVE"))
        return fail("vinculo_inativo", "A conexão já foi desfeita.");
      if (m.includes("LINK_REVOKE_FORBIDDEN"))
        return fail(
          "nao_e_dono_da_crianca",
          "Só quem cadastrou a criança pode desfazer a conexão.",
        );
      throw error;
    }
    const { error: uErr } = await db
      .from("patient_child_links")
      .update({ revoke_reason_code: "pedido_familia" })
      .eq("id", link.id);
    if (uErr)
      console.error("[clinic] falha ao gravar motivo da revogação", uErr.code ?? "sem_codigo");

    await logClinicEvent(userId, "clinic_link_revoked_by_family", {
      clinic_id: link.clinic_id as string,
      patient_id: link.patient_id as string,
      link_id: link.id as string,
      child_id: link.child_id as string,
    });
    return ok(undefined);
  });
}

export function ackRevokedNotice(userId: string, linkId: string): Promise<Result<void>> {
  return run(async () => {
    const { data: link } = await db
      .from("patient_child_links")
      .select("id, child_id, status")
      .eq("id", linkId)
      .maybeSingle();
    if (!link) return fail("nao_encontrado", "Conexão não encontrada.");
    const visible = (await accessibleChildIds(userId)).includes(link.child_id as string);
    if (!visible) return fail("nao_encontrado", "Conexão não encontrada.");
    await assertChildOwner(link.child_id as string, userId);
    if (link.status !== "revogado") return fail("dados_invalidos", "Esta conexão continua ativa.");
    const { error } = await db
      .from("patient_child_links")
      .update({ family_notified_at: new Date().toISOString() })
      .eq("id", linkId)
      .is("family_notified_at", null);
    if (error) throw error;
    return ok(undefined);
  });
}
