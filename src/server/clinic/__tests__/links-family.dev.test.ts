// Integração contra o banco de TESTES (TEAmo - Dev). Nunca roda em produção:
// exige DEV_INTEGRATION=1 e a URL do projeto Dev. Seed fictício "Clínica
// Girassol QA". Cria e apaga os próprios dados (paciente, responsável,
// criança, sessões); o seed não é alterado, exceto por uma sessão futura do
// Davi criada (e apagada) aqui.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { db } from "@/server/clinic/access.server";
import {
  acceptLinkInvite,
  ackRevokedNotice,
  createLinkInvite,
  getFamilyLinkInvite,
  getLinkInvitePreview,
  listFamilyClinicLinks,
  revokeLinkByClinic,
  revokeLinkByFamily,
} from "@/server/clinic/links.service";
import { confirmFamilySessions, listFamilyClinicSessions } from "@/server/clinic/family.service";
import { saveFamilyNote, unpublishFamilyNote } from "@/server/clinic/family-notes.service";
import { familyConfirmInput, type LinkInvitePreview, type Result } from "@/types/fatia1";

const RUN =
  process.env.DEV_INTEGRATION === "1" &&
  (process.env.SUPABASE_URL ?? "").includes("lrbpuznfwqzhqudptnyj");

const CLINIC = "a0000000-0000-4000-b000-000000000001";
const DAVI = "b2000000-0000-4000-b000-000000000001";
const ANA_CHILD = "b3000000-0000-4000-b000-000000000001";
const ROOM = "b1000000-0000-4000-b000-000000000001";
const EMAILS = {
  renata: "girassol-renata@example.com",
  joice: "girassol-joice@example.com",
  lucas: "girassol-lucas@example.com",
  ana: "girassol-ana@example.com",
  carlos: "girassol-carlos@example.com",
  juliana: "girassol-juliana@example.com",
  lourdes: "girassol-lourdes@example.com",
  outra: "qa-coordenacao@example.com",
} as const;
type Who = keyof typeof EMAILS;

const FAMILY_SESSION_KEYS = [
  "id",
  "childId",
  "linkId",
  "minNoticeHours",
  "clinicName",
  "date",
  "startTime",
  "durationMinutes",
  "specialty",
  "professionalFirstName",
  "location",
  "roomName",
  "status",
  "isReplacement",
  "familyConfirmation",
  "canChangeConfirmation",
  "familyNote",
  "clinicMessage",
].sort();

function expectOk<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`esperava ok, veio ${r.error}: ${r.message}`);
  return r.data;
}
function expectErr<T>(r: Result<T>, ...codes: string[]) {
  expect(r.ok).toBe(false);
  if (!r.ok) expect(codes).toContain(r.error);
}
const tokenOf = (url: string) => url.split("/convite-familia/")[1];
const rnd = (min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1));
const pad = (n: number) => String(n).padStart(2, "0");

describe.skipIf(!RUN)("fatia 1 · vínculo e visão da família (Dev)", { timeout: 60_000 }, () => {
  const ids = {} as Record<Who, string>;
  const ts = Date.now();
  let patientId = "";
  let guardianId = "";
  let julianaChild = "";
  let daviFutureSession = "";
  let realizedSession = "";
  let firstToken = "";
  let token = "";
  let term: LinkInvitePreview["term"];
  let linkId = "";
  let secondChild = "";

  beforeAll(async () => {
    const { data: list, error } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 });
    if (error) throw error;
    for (const [k, email] of Object.entries(EMAILS) as [Who, string][]) {
      const u = list.users.find((x) => x.email === email);
      if (!u) throw new Error(`usuário de seed ausente: ${k}`);
      ids[k] = u.id;
    }

    const { data: p, error: pErr } = await db
      .from("patient_profiles")
      .insert({
        clinic_id: CLINIC,
        child_full_name: `Integração QA ${ts}`,
        child_birthdate: "2020-05-10",
        payer_type: "particular",
        source: "manual",
        care_status: "ativo",
        created_by: ids.renata,
      })
      .select("id")
      .single();
    if (pErr) throw pErr;
    patientId = p.id;

    const { data: g, error: gErr } = await db
      .from("patient_guardians")
      .insert({
        clinic_id: CLINIC,
        patient_id: patientId,
        full_name: "Responsável Integração QA",
        relationship: "mae",
        email: EMAILS.juliana,
        is_legal_guardian: true,
        is_financial_guardian: true,
        created_by: ids.renata,
      })
      .select("id")
      .single();
    if (gErr) throw gErr;
    guardianId = g.id;

    const { data: c, error: cErr } = await db
      .from("children")
      .insert({
        user_id: ids.juliana,
        name: `Criança Integração QA ${ts}`,
        birth_date: "2020-05-10",
        created_by_type: "parent",
      })
      .select("id")
      .single();
    if (cErr) throw cErr;
    julianaChild = c.id;

    // Sessões próprias (data/hora aleatórias para não colidir com o seed nem com outra execução).
    for (let attempt = 0; attempt < 5 && !daviFutureSession; attempt++) {
      const { data: s } = await db
        .from("clinic_sessions")
        .insert({
          clinic_id: CLINIC,
          patient_id: DAVI,
          patient_name: "Davi QA",
          therapist_user_id: ids.lucas,
          room_id: ROOM,
          location: "clinica",
          specialty: "aba",
          session_date: `2027-${pad(rnd(1, 6))}-${pad(rnd(1, 28))}`,
          start_time: `${pad(rnd(7, 18))}:${pick(["00", "10", "20", "30", "40", "50"])}`,
          duration_minutes: 50,
          session_type: "terapeutica",
          status: "agendada",
          notes: "nota interna QA (não pode vazar)",
        })
        .select("id")
        .maybeSingle();
      if (s) daviFutureSession = s.id;
    }
    if (!daviFutureSession) throw new Error("não criou sessão futura do Davi");

    for (let attempt = 0; attempt < 5 && !realizedSession; attempt++) {
      const { data: s } = await db
        .from("clinic_sessions")
        .insert({
          clinic_id: CLINIC,
          patient_id: patientId,
          patient_name: `Integração QA ${ts}`,
          therapist_user_id: ids.lucas,
          room_id: ROOM,
          location: "clinica",
          specialty: "aba",
          session_date: `2026-${pad(rnd(1, 10))}-${pad(rnd(1, 28))}`,
          start_time: `${pad(rnd(7, 18))}:${pick(["05", "15", "25", "35", "45", "55"])}`,
          duration_minutes: 50,
          session_type: "terapeutica",
          status: "realizada",
        })
        .select("id")
        .maybeSingle();
      if (s) realizedSession = s.id;
    }
    if (!realizedSession) throw new Error("não criou sessão realizada");
  }, 60_000);

  afterAll(async () => {
    // Melhor esforço: o livro de consentimento é append-only e pode segurar a criança.
    const steps: [string, () => Promise<unknown>][] = [
      [
        "notes",
        () =>
          db
            .from("clinic_session_family_notes")
            .delete()
            .in("session_id", [realizedSession, daviFutureSession].filter(Boolean)),
      ],
      [
        "sessions",
        () =>
          db
            .from("clinic_sessions")
            .delete()
            .in("id", [realizedSession, daviFutureSession].filter(Boolean)),
      ],
      ["links", () => db.from("patient_child_links").delete().eq("patient_id", patientId)],
      ["invites", () => db.from("patient_link_invites").delete().eq("patient_id", patientId)],
      ["guardians", () => db.from("patient_guardians").delete().eq("patient_id", patientId)],
      ["patient", () => db.from("patient_profiles").delete().eq("id", patientId)],
      ["child", () => db.from("children").delete().eq("id", julianaChild)],
      ["child2", () => db.from("children").delete().eq("id", secondChild)],
    ];
    for (const [name, fn] of steps) {
      const r = (await fn()) as { error?: { code?: string } | null };
      if (r?.error) console.warn(`[teste] limpeza ${name} não concluída`, r.error.code ?? "");
    }
  }, 60_000);

  // ── Convite ────────────────────────────────────────────────────────────────
  it("coordenação cria convite; um segundo convite cancela o primeiro", async () => {
    const first = expectOk(
      await createLinkInvite(ids.renata, { clinicId: CLINIC, patientId, guardianId }),
    );
    expect(first.url).toMatch(/\/convite-familia\/[A-Za-z0-9_-]{43}$/);
    expect(first.email).toBe(EMAILS.juliana);
    firstToken = tokenOf(first.url);

    const second = expectOk(
      await createLinkInvite(ids.renata, { clinicId: CLINIC, patientId, guardianId }),
    );
    token = tokenOf(second.url);
    expect(token).not.toBe(firstToken);

    // O banco guarda só o hash.
    const { data: rows } = await db
      .from("patient_link_invites")
      .select("token_sha256")
      .eq("patient_id", patientId);
    expect(JSON.stringify(rows)).not.toContain(token);

    expectErr(await getLinkInvitePreview(firstToken, null), "convite_invalido");
    expectOk(await getLinkInvitePreview(token, null));
  });

  it("recepção também convida (decisão do Atlas); o convite novo substitui o anterior", async () => {
    const byReception = expectOk(
      await createLinkInvite(ids.joice, { clinicId: CLINIC, patientId, guardianId }),
    );
    expectErr(await getLinkInvitePreview(token, null), "convite_invalido");
    token = tokenOf(byReception.url);
    expectOk(await getLinkInvitePreview(token, null));
  });

  it("convite só para responsável legal (S4)", async () => {
    await db.from("patient_guardians").update({ is_legal_guardian: false }).eq("id", guardianId);
    try {
      expectErr(
        await createLinkInvite(ids.renata, { clinicId: CLINIC, patientId, guardianId }),
        "dados_invalidos",
      );
    } finally {
      await db.from("patient_guardians").update({ is_legal_guardian: true }).eq("id", guardianId);
    }
    expectOk(await getLinkInvitePreview(token, null)); // o convite aberto continua valendo
  });

  it("coordenação de outra clínica não cria convite", async () => {
    expectErr(
      await createLinkInvite(ids.outra, { clinicId: CLINIC, patientId, guardianId }),
      "sem_acesso",
    );
  });

  it("paciente já conectado não recebe convite", async () => {
    const { data: g } = await db
      .from("patient_guardians")
      .select("id")
      .eq("patient_id", DAVI)
      .limit(1);
    const gid = (g ?? [])[0]?.id ?? guardianId;
    expectErr(
      await createLinkInvite(ids.renata, { clinicId: CLINIC, patientId: DAVI, guardianId: gid }),
      "crianca_ja_conectada",
      "nao_encontrado",
      "dados_invalidos",
    );
  });

  it("preview: e-mail mascarado; crianças só para quem está logado", async () => {
    const anon = expectOk(await getLinkInvitePreview(token, null));
    expect(anon.inviteEmailMasked).toBe("gi***@example.com");
    // S5/C2: nada da criança sem login.
    expect(anon.patientFirstName).toBe("");
    expect(anon.clinicName).toBe("Clínica Girassol QA");
    expect(anon.eligibleChildren).toEqual([]);
    expect(anon.term.kind).toBe("vinculo_clinica");
    expect(anon.term.purposes.map((p) => [p.id, p.required])).toEqual([
      ["vinculo_clinica", true],
      ["vinculo_clinica_plano", false],
    ]);
    expect(JSON.stringify(anon)).not.toContain(EMAILS.juliana);

    const logged = expectOk(await getLinkInvitePreview(token, ids.juliana));
    expect(logged.eligibleChildren.map((c) => c.id)).toContain(julianaChild);
    term = logged.term;
  });

  it("C2: visão do convite por estado; dados da criança só com o e-mail do convite", async () => {
    const lookup = async (id: string) => {
      const k = (Object.keys(ids) as Who[]).find((w) => ids[w] === id);
      return k ? EMAILS[k] : null;
    };
    const anon = expectOk(await getFamilyLinkInvite(token, null, lookup));
    expect(anon.state).toBe("valido");
    expect(anon.inviteEmailMasked).toBe("gi***@example.com");
    expect(anon.patientPreview).toBeNull();
    expect(anon.children).toEqual([]);
    expect(anon.term).toBeNull();

    const outra = expectOk(await getFamilyLinkInvite(token, ids.ana, lookup));
    expect(outra.state).toBe("outro_email");
    expect(outra.viewerEmailMasked).toBe("gi***@example.com");
    expect(outra.patientPreview).toBeNull();

    const dona = expectOk(await getFamilyLinkInvite(token, ids.juliana, lookup));
    expect(dona.state).toBe("valido");
    expect(dona.viewerCanAccept).toBe(true);
    expect(dona.patientPreview?.name).toBe(`Integração QA ${ts}`);
    expect(dona.term?.version).toBe("2026-11-27.v1");
    expect(dona.children.find((c) => c.id === julianaChild)?.alreadyLinked).toBe(false);
    expect(JSON.stringify(dona)).not.toContain(EMAILS.juliana);

    expect(expectOk(await getFamilyLinkInvite(firstToken, null, lookup)).state).toBe("cancelado");
    expect(expectOk(await getFamilyLinkInvite("x".repeat(43), null, lookup)).state).toBe(
      "nao_encontrado",
    );
    expect(expectOk(await getFamilyLinkInvite("curto", null, lookup)).state).toBe("nao_encontrado");
  });

  // ── Aceite ─────────────────────────────────────────────────────────────────
  const acceptInput = (childId: string, grantLink = true) => ({
    token,
    childChoice: { mode: "existente" as const, childId },
    termVersion: term.version,
    termSha256: term.sha256,
    purposes: [
      { id: "vinculo_clinica" as const, granted: grantLink },
      { id: "vinculo_clinica_plano" as const, granted: false },
    ],
    guardianDeclaration: true as const,
  });

  it("aceite com outro e-mail -> convite_outro_email", async () => {
    const { data: kids } = await db
      .from("children")
      .select("id")
      .eq("user_id", ids.carlos)
      .limit(1);
    const carlosChild = (kids ?? [])[0]?.id ?? julianaChild;
    expectErr(
      await acceptLinkInvite(ids.carlos, EMAILS.carlos, acceptInput(carlosChild), null, "vitest"),
      "convite_outro_email",
    );
  });

  it("aceite com criança de outra pessoa -> nao_e_dono_da_crianca", async () => {
    expectErr(
      await acceptLinkInvite(ids.juliana, EMAILS.juliana, acceptInput(ANA_CHILD), null, "vitest"),
      "nao_e_dono_da_crianca",
    );
  });

  it("aceite sem marcar a conexão -> dados_invalidos", async () => {
    expectErr(
      await acceptLinkInvite(
        ids.juliana,
        EMAILS.juliana,
        acceptInput(julianaChild, false),
        null,
        "vitest",
      ),
      "dados_invalidos",
    );
  });

  it("aceite correto cria o vínculo; segundo aceite do mesmo token -> convite_invalido", async () => {
    const link = expectOk(
      await acceptLinkInvite(
        ids.juliana,
        EMAILS.juliana,
        acceptInput(julianaChild),
        null,
        "vitest",
      ),
    );
    expect(link.childId).toBe(julianaChild);
    expect(link.clinicName).toBe("Clínica Girassol QA");
    linkId = link.linkId;
    const { data: row } = await db
      .from("patient_child_links")
      .select("status, consent_record_id, patient_id")
      .eq("id", linkId)
      .single();
    expect(row.status).toBe("ativo");
    expect(row.patient_id).toBe(patientId);
    expect(row.consent_record_id).toBeTruthy();

    expectErr(
      await acceptLinkInvite(ids.juliana, EMAILS.juliana, acceptInput(julianaChild), null, "vitest"),
      "convite_invalido",
    );
  });

  it("C2: convite aceito aparece como usado", async () => {
    const r = expectOk(await getFamilyLinkInvite(token, null, async () => null));
    expect(r.state).toBe("usado");
    expect(r.patientPreview).toBeNull();
  });

  it("C2: segundo responsável legal recebe convite e tem o próprio vínculo (S4)", async () => {
    const { data: g2, error: gErr } = await db
      .from("patient_guardians")
      .insert({
        clinic_id: CLINIC,
        patient_id: patientId,
        full_name: "Segundo Responsável Integração QA",
        relationship: "pai",
        email: EMAILS.carlos,
        is_legal_guardian: true,
        is_financial_guardian: false,
        created_by: ids.renata,
      })
      .select("id")
      .single();
    if (gErr) throw gErr;
    const { data: c2, error: cErr } = await db
      .from("children")
      .insert({
        user_id: ids.carlos,
        name: `Criança Integração QA 2 ${ts}`,
        birth_date: "2020-05-10",
        created_by_type: "parent",
      })
      .select("id")
      .single();
    if (cErr) throw cErr;
    secondChild = c2.id;
    // O primeiro responsável já está conectado: o segundo ainda recebe convite.
    const inv = expectOk(
      await createLinkInvite(ids.renata, { clinicId: CLINIC, patientId, guardianId: g2.id }),
    );
    const tk = tokenOf(inv.url);
    // O convite do segundo não cancela nada do primeiro.
    const l2 = expectOk(
      await acceptLinkInvite(
        ids.carlos,
        EMAILS.carlos,
        { ...acceptInput(secondChild), token: tk },
        null,
        "vitest",
      ),
    );
    const { data: rows } = await db
      .from("patient_child_links")
      .select("id, status, accepted_by_user_id")
      .eq("patient_id", patientId)
      .eq("status", "ativo");
    expect(((rows ?? []) as { id: string }[]).map((r) => r.id).sort()).toEqual([linkId, l2.linkId].sort());
    // Responsável que não é legal não recebe convite.
    await db.from("patient_guardians").update({ is_legal_guardian: false }).eq("id", g2.id);
    expectErr(
      await createLinkInvite(ids.renata, { clinicId: CLINIC, patientId, guardianId: g2.id }),
      "dados_invalidos",
    );
    // Um não desfaz o vínculo do outro: Carlos revoga só o dele.
    expectOk(await revokeLinkByFamily(ids.carlos, { linkId: l2.linkId }));
    const { data: still } = await db
      .from("patient_child_links")
      .select("status")
      .eq("id", linkId)
      .single();
    expect(still.status).toBe("ativo");
  });

  it("Juliana lista o vínculo", async () => {
    const links = expectOk(await listFamilyClinicLinks(ids.juliana));
    const mine = links.find((l) => l.linkId === linkId);
    expect(mine?.childId).toBe(julianaChild);
    expect(mine?.childName).toBe(`Criança Integração QA ${ts}`);
    expect(mine?.revokedNotice).toBeNull();
    // Não vê vínculos de outras famílias.
    expect(links.every((l) => l.childId !== ANA_CHILD)).toBe(true);
  });

  // ── Agenda da família ──────────────────────────────────────────────────────
  it("Ana lista sessões do Davi só com os campos permitidos", async () => {
    const sessions = expectOk(
      await listFamilyClinicSessions(ids.ana, { from: "2026-11-01", to: "2027-10-31" }),
    );
    const s = sessions.find((x) => x.id === daviFutureSession);
    expect(s).toBeTruthy();
    for (const x of sessions) expect(Object.keys(x).sort()).toEqual(FAMILY_SESSION_KEYS);
    expect(s).not.toHaveProperty("notes");
    expect(s).not.toHaveProperty("coverageStatus");
    expect(s).not.toHaveProperty("coverage_status");
    expect(JSON.stringify(sessions)).not.toContain("nota interna QA");
    expect(s?.childId).toBe(ANA_CHILD);
    expect(s?.professionalFirstName).toBe("Lucas");
    expect(s?.canChangeConfirmation).toBe(true);
    // Sessões do paciente de teste (outra família) não aparecem para a Ana.
    expect(sessions.some((x) => x.id === realizedSession)).toBe(false);
  });

  it("Ana confirma e depois avisa que não vai; status continua agendada", async () => {
    const [c] = expectOk(
      await confirmFamilySessions(ids.ana, {
        sessionIds: [daviFutureSession],
        answer: "confirmada",
      }),
    );
    expect(c.familyConfirmation).toBe("confirmada");

    const [n] = expectOk(
      await confirmFamilySessions(ids.ana, {
        sessionIds: [daviFutureSession],
        answer: "nao_vai",
        absenceReason: "doenca",
        note: "febre",
      }),
    );
    expect(n.familyConfirmation).toBe("nao_vai");
    expect(n.familyNote).toBe("febre");
    const { data: row } = await db
      .from("clinic_sessions")
      .select("status, absence_notified_by, absence_reason_code, family_confirmed_at")
      .eq("id", daviFutureSession)
      .single();
    expect(row.status).toBe("agendada");
    expect(row.absence_notified_by).toBe("familia");
    expect(row.absence_reason_code).toBe("doenca");
    expect(row.family_confirmed_at).toBeTruthy();
  });

  it("'nao_vai' sem motivo falha no schema", () => {
    expect(
      familyConfirmInput.safeParse({ sessionIds: [daviFutureSession], answer: "nao_vai" }).success,
    ).toBe(false);
  });

  it("sessão passada não pode ser confirmada", async () => {
    // A sessão realizada é do paciente da Juliana (vínculo ativo agora).
    expectErr(
      await confirmFamilySessions(ids.juliana, {
        sessionIds: [realizedSession],
        answer: "confirmada",
      }),
      "dados_invalidos",
    );
  });

  it("Carlos (sem vínculo com o Davi) não confirma sessão do Davi", async () => {
    expectErr(
      await confirmFamilySessions(ids.carlos, {
        sessionIds: [daviFutureSession],
        answer: "confirmada",
      }),
      "sem_acesso",
      "nao_encontrado",
    );
    const sessions = expectOk(
      await listFamilyClinicSessions(ids.carlos, { from: "2026-11-01", to: "2027-10-31" }),
    );
    expect(sessions.some((x) => x.id === daviFutureSession)).toBe(false);
  });

  // ── Recado da sessão ───────────────────────────────────────────────────────
  it("recepção não escreve recado; Lucas salva rascunho e publica; não edita publicado", async () => {
    expectErr(
      await saveFamilyNote(ids.joice, {
        clinicId: CLINIC,
        sessionId: realizedSession,
        body: "x",
        publish: false,
      }),
      "sem_acesso",
    );
    expectErr(
      await saveFamilyNote(ids.lucas, {
        clinicId: CLINIC,
        sessionId: daviFutureSession,
        body: "x",
        publish: false,
      }),
      "dados_invalidos",
    );

    const draft = expectOk(
      await saveFamilyNote(ids.lucas, {
        clinicId: CLINIC,
        sessionId: realizedSession,
        body: "Rascunho QA",
        publish: false,
      }),
    );
    expect(draft.status).toBe("rascunho");
    let fam = expectOk(
      await listFamilyClinicSessions(ids.juliana, { from: "2026-01-01", to: "2026-12-31" }),
    );
    expect(fam.find((x) => x.id === realizedSession)?.clinicMessage).toBeNull();

    const pub = expectOk(
      await saveFamilyNote(ids.lucas, {
        clinicId: CLINIC,
        sessionId: realizedSession,
        body: "Recado QA publicado",
        publish: true,
      }),
    );
    expect(pub.status).toBe("publicado");
    expect(pub.publishedAt).toBeTruthy();
    expect(pub.authorName.startsWith("Lucas")).toBe(true);

    fam = expectOk(
      await listFamilyClinicSessions(ids.juliana, { from: "2026-01-01", to: "2026-12-31" }),
    );
    expect(fam.find((x) => x.id === realizedSession)?.clinicMessage?.body).toBe(
      "Recado QA publicado",
    );

    expectErr(
      await saveFamilyNote(ids.lucas, {
        clinicId: CLINIC,
        sessionId: realizedSession,
        body: "edição",
        publish: true,
      }),
      "sem_acesso",
    );
  });

  it("só a coordenação despublica", async () => {
    expectErr(
      await unpublishFamilyNote(ids.lucas, {
        clinicId: CLINIC,
        sessionId: realizedSession,
        reason: "teste QA",
      }),
      "sem_acesso",
    );
    const un = expectOk(
      await unpublishFamilyNote(ids.renata, {
        clinicId: CLINIC,
        sessionId: realizedSession,
        reason: "teste QA",
      }),
    );
    expect(un.status).toBe("despublicado");
    const fam = expectOk(
      await listFamilyClinicSessions(ids.juliana, { from: "2026-01-01", to: "2026-12-31" }),
    );
    expect(fam.find((x) => x.id === realizedSession)?.clinicMessage).toBeNull();
  });

  // ── Revogação ──────────────────────────────────────────────────────────────
  it("coordenação desfaz a conexão; família vê o aviso uma vez", async () => {
    expectErr(
      await revokeLinkByClinic(ids.joice, { clinicId: CLINIC, patientId, reason: "alta" }),
      "sem_acesso",
    );
    expectErr(
      await revokeLinkByClinic(ids.renata, { clinicId: CLINIC, patientId, reason: "outro" }),
      "motivo_obrigatorio",
    );
    expectOk(await revokeLinkByClinic(ids.renata, { clinicId: CLINIC, patientId, reason: "alta" }));
    const { data: row } = await db
      .from("patient_child_links")
      .select("status, revoked_by_side, revoke_reason_code")
      .eq("id", linkId)
      .single();
    expect(row).toMatchObject({
      status: "revogado",
      revoked_by_side: "clinica",
      revoke_reason_code: "alta",
    });

    let links = expectOk(await listFamilyClinicLinks(ids.juliana));
    expect(links.find((l) => l.linkId === linkId)?.revokedNotice?.by).toBe("clinica");
    const fam = expectOk(
      await listFamilyClinicSessions(ids.juliana, { from: "2026-01-01", to: "2026-12-31" }),
    );
    expect(fam.some((x) => x.id === realizedSession)).toBe(false);

    expectOk(await ackRevokedNotice(ids.juliana, linkId));
    links = expectOk(await listFamilyClinicLinks(ids.juliana));
    expect(links.some((l) => l.linkId === linkId)).toBe(false);
  });

  it("nova conexão e Juliana revoga o próprio vínculo", async () => {
    const inv = expectOk(
      await createLinkInvite(ids.renata, { clinicId: CLINIC, patientId, guardianId }),
    );
    token = tokenOf(inv.url);
    const link = expectOk(
      await acceptLinkInvite(ids.juliana, EMAILS.juliana, acceptInput(julianaChild), null, "vitest"),
    );
    linkId = link.linkId;

    expectErr(await revokeLinkByFamily(ids.carlos, { linkId }), "nao_encontrado");
    expectOk(await revokeLinkByFamily(ids.juliana, { linkId, reasonText: "teste QA" }));
    const { data: row } = await db
      .from("patient_child_links")
      .select("status, revoked_by_side, revoke_reason_code")
      .eq("id", linkId)
      .single();
    expect(row).toMatchObject({
      status: "revogado",
      revoked_by_side: "familia",
      revoke_reason_code: "pedido_familia",
    });
    expectErr(await revokeLinkByFamily(ids.juliana, { linkId }), "vinculo_inativo");
    const links = expectOk(await listFamilyClinicLinks(ids.juliana));
    expect(links.some((l) => l.linkId === linkId)).toBe(false);
  });
});

function pick<T>(xs: T[]): T {
  return xs[Math.floor(Math.random() * xs.length)];
}
