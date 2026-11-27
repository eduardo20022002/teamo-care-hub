// Integração contra o banco de TESTES (TEAmo - Dev). Nunca produção.
// Roda só com DEV_INTEGRATION=1 e SUPABASE_URL do projeto Dev:
//   DEV_INTEGRATION=1 SUPABASE_URL="$TEAMO_DEV_SUPABASE_URL" \
//   SUPABASE_SERVICE_ROLE_KEY="$TEAMO_DEV_SUPABASE_SECRET_KEY" \
//   npx vitest run src/server/clinic/__tests__/patients.dev.test.ts
// Dados: seed fictício "Clínica Girassol QA". Tudo o que o teste cria tem "QA" no nome.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { db } from "@/server/clinic/access.server";
import {
  archivePatient,
  createPatient,
  endCareTeam,
  getPatient,
  listPatients,
  setCareTeam,
  updatePatient,
} from "@/server/clinic/patients.service";
import {
  getClinicContext,
  listClinicMembers,
  updateClinicMember,
} from "@/server/clinic/members.service";
import { patientInput, type PatientInput, type Result } from "@/types/fatia1";

const RUN =
  process.env.DEV_INTEGRATION === "1" &&
  (process.env.SUPABASE_URL ?? "").includes("lrbpuznfwqzhqudptnyj");

const CLINIC = "a0000000-0000-4000-b000-000000000001";
const P = (n: string) => `b2000000-0000-4000-b000-0000000000${n}`;
const DAVI = P("01");
const SOFIA = P("02");
const PEDRO = P("03");
const ARTHUR = P("04");
const SEED_IDS = ["01", "02", "03", "04", "05", "06", "07", "08", "09", "0a"].map(P);
/** Outros testes do Dev podem criar pacientes "QA" temporários em paralelo: conta só o seed. */
const seedOnly = (ids: string[]) => ids.filter((id) => SEED_IDS.includes(id)).sort();

const EMAILS = {
  renata: "girassol-renata@example.com",
  joice: "girassol-joice@example.com",
  claudia: "girassol-claudia@example.com",
  lucas: "girassol-lucas@example.com",
  bianca: "girassol-bianca@example.com",
  henrique: "girassol-henrique@example.com",
  patricia: "girassol-patricia@example.com",
  marcos: "girassol-marcos@example.com",
  qaCoord: "qa-coordenacao@example.com",
} as const;
type Who = keyof typeof EMAILS;
const U = {} as Record<Who, string>;
let OTHER_CLINIC = "";
/** Pacientes criados pelo teste: arquivados no fim mesmo se um teste falhar. */
const created: string[] = [];

function expectOk<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(`esperava ok, veio ${r.error}: ${r.message}`);
  return r.data;
}
function expectErr<T>(r: Result<T>, code: string) {
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error).toBe(code);
}

const stamp = Date.now();
function newPatient(over: Partial<PatientInput> = {}): PatientInput {
  return {
    clinicId: CLINIC,
    fullName: `Integração QA ${stamp}`,
    birthdate: "2020-03-15",
    payerType: "particular",
    diagnosisText: "Hipótese QA",
    cid: null,
    specialties: ["aba"],
    careStatus: "ativo",
    childCpf: null,
    address: null,
    school: "Escola QA",
    emergencyContact: null,
    routineNotes: null,
    guardians: [
      {
        fullName: "Responsável QA",
        relationship: "mae",
        phone: "11999990000",
        email: "responsavel-qa@example.com",
        cpf: "12345678901",
        isLegalGuardian: true,
        isFinancialGuardian: true,
      },
    ],
    queueEntryId: null,
    ...over,
  };
}

describe.skipIf(!RUN)("fatia 1 · pacientes e equipe (TEAmo - Dev)", () => {
  beforeAll(async () => {
    const wanted = new Map<string, Who>(Object.entries(EMAILS).map(([k, e]) => [e, k as Who]));
    for (let page = 1; page <= 20 && Object.keys(U).length < wanted.size; page++) {
      const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page, perPage: 200 });
      if (error) throw error;
      for (const u of data.users) {
        const k = u.email ? wanted.get(u.email.toLowerCase()) : undefined;
        if (k) U[k] = u.id;
      }
      if (data.users.length < 200) break;
    }
    for (const k of Object.keys(EMAILS) as Who[])
      if (!U[k]) throw new Error(`usuário de teste ausente: ${k}`);
    const { data: m } = await db
      .from("clinic_members")
      .select("clinic_id")
      .eq("user_id", U.qaCoord)
      .neq("clinic_id", CLINIC)
      .limit(1);
    OTHER_CLINIC = (m?.[0]?.clinic_id as string) ?? "";
  }, 60_000);

  afterAll(async () => {
    if (created.length === 0) return;
    await db
      .from("patient_profiles")
      .update({ archived_at: new Date().toISOString() })
      .eq("clinic_id", CLINIC)
      .in("id", created)
      .is("archived_at", null);
  });

  it("contexto: Renata é coordenação da Girassol, com as chaves da clínica", async () => {
    const ctx = expectOk(await getClinicContext(U.renata, { clinicId: CLINIC }));
    expect(ctx.role).toBe("coordinator");
    expect(ctx.clinicName).toBe("Clínica Girassol QA");
    expect(typeof ctx.settings.familySeesInsurance).toBe("boolean");
    expectErr(await getClinicContext(U.qaCoord, { clinicId: CLINIC }), "sem_acesso");
  });

  it("recepção lista os 10 pacientes e vê CPF só mascarado", async () => {
    const list = expectOk(await listPatients(U.joice, { clinicId: CLINIC }));
    expect(seedOnly(list.map((p) => p.id))).toEqual([...SEED_IDS].sort());
    const davi = list.find((p) => p.id === DAVI)!;
    expect(davi.familyLink).toBe("conectada");
    expect(list.find((p) => p.id === SOFIA)!.familyLink).toBe("convite_pendente");
    expect(
      davi.nextSessionAt === null || /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(davi.nextSessionAt),
    ).toBe(true);

    // Achar um paciente do seed com responsável com CPF e conferir a máscara.
    const { data: withCpf } = await db
      .from("patient_guardians")
      .select("patient_id")
      .eq("clinic_id", CLINIC)
      .not("cpf", "is", null)
      .is("archived_at", null)
      .limit(1);
    const pid = withCpf?.[0]?.patient_id as string;
    expect(pid).toBeTruthy();
    const detail = expectOk(await getPatient(U.joice, { clinicId: CLINIC, patientId: pid }));
    const masked = detail.guardians.map((g) => g.cpfMasked).filter(Boolean) as string[];
    expect(masked.length).toBeGreaterThan(0);
    for (const m of masked) expect(m).toMatch(/^\*\*\*\.\*\*\*\.\*\d{2}-\d{2}$/);
  });

  it("busca por nome escapa curingas (% e _ não viram 'tudo')", async () => {
    expect(
      expectOk(await listPatients(U.joice, { clinicId: CLINIC, q: "davi" })).map((p) => p.id),
    ).toEqual([DAVI]);
    expect(expectOk(await listPatients(U.joice, { clinicId: CLINIC, q: "%" }))).toHaveLength(0);
    expect(expectOk(await listPatients(U.joice, { clinicId: CLINIC, q: "_" }))).toHaveLength(0);
  });

  it("Lucas (AT) lista só os pacientes da equipe dele: Davi, Pedro e Arthur", async () => {
    const list = expectOk(await listPatients(U.lucas, { clinicId: CLINIC }));
    expect(list.map((p) => p.id).sort()).toEqual([DAVI, PEDRO, ARTHUR].sort());
  });

  it("Lucas pedindo paciente fora da equipe recebe nao_encontrado; dentro vê sem CPF", async () => {
    expectErr(await getPatient(U.lucas, { clinicId: CLINIC, patientId: SOFIA }), "nao_encontrado");
    const davi = expectOk(await getPatient(U.lucas, { clinicId: CLINIC, patientId: DAVI }));
    expect(davi.guardians.every((g) => g.cpfMasked === null)).toBe(true);
    expect(davi.cid).toBe("F84.0");
    const roles = davi.careTeam.map((t) => t.careRole).sort();
    expect(roles).toEqual(["at", "supervisor", "terapeuta"]);
    expect(davi.careTeam.every((t) => t.name.length > 0)).toBe(true);
    expect(davi.link?.state).toBe("conectada");
  });

  it("faturamento lista todos e não recebe CPF", async () => {
    const all = expectOk(await listPatients(U.claudia, { clinicId: CLINIC }));
    expect(seedOnly(all.map((p) => p.id))).toEqual([...SEED_IDS].sort());
    const { data: withCpf } = await db
      .from("patient_guardians")
      .select("patient_id")
      .eq("clinic_id", CLINIC)
      .not("cpf", "is", null)
      .limit(1);
    const detail = expectOk(
      await getPatient(U.claudia, {
        clinicId: CLINIC,
        patientId: withCpf![0].patient_id as string,
      }),
    );
    expect(detail.guardians.every((g) => g.cpfMasked === null)).toBe(true);
  });

  it("coordenação de outra clínica: sem_acesso na Girassol e nao_encontrado pela própria clínica", async () => {
    expectErr(await listPatients(U.qaCoord, { clinicId: CLINIC }), "sem_acesso");
    expectErr(await getPatient(U.qaCoord, { clinicId: CLINIC, patientId: DAVI }), "sem_acesso");
    expectErr(await listClinicMembers(U.qaCoord, { clinicId: CLINIC }), "sem_acesso");
    expect(OTHER_CLINIC).toBeTruthy();
    expectErr(
      await getPatient(U.qaCoord, { clinicId: OTHER_CLINIC, patientId: DAVI }),
      "nao_encontrado",
    );
  });

  it("convênio sem CID: schema e service recusam com dados_invalidos", async () => {
    const bad = newPatient({ payerType: "convenio", cid: null, fullName: `Sem CID QA ${stamp}` });
    expect(patientInput.safeParse(bad).success).toBe(false);
    expectErr(await createPatient(U.joice, bad), "dados_invalidos");
  });

  it("terapeuta não cria paciente", async () => {
    expectErr(
      await createPatient(U.bianca, newPatient({ fullName: `Terapeuta QA ${stamp}` })),
      "sem_acesso",
    );
  });

  it("recepção cria paciente; segunda vez avisa duplicidade; edita, monta equipe e arquiva", async () => {
    const first = expectOk(await createPatient(U.joice, newPatient()));
    created.push(first.patientId);
    expect(first.duplicateWarning).toBe(false);
    // mesmo nome com outra caixa/acento ainda é duplicado
    const second = expectOk(
      await createPatient(U.joice, newPatient({ fullName: `integracao qa ${stamp}` })),
    );
    created.push(second.patientId);
    expect(second.duplicateWarning).toBe(true);

    const d1 = expectOk(
      await getPatient(U.joice, { clinicId: CLINIC, patientId: first.patientId }),
    );
    expect(d1.source).toBe("manual");
    expect(d1.school).toBe("Escola QA");
    expect(d1.guardians).toHaveLength(1);
    expect(d1.guardians[0].cpfMasked).toBe("***.***.*89-01");
    expect(d1.familyLink).toBe("sem_convite");

    // edita: mantém o responsável (CPF não reenviado é preservado) e adiciona outro
    const g0 = d1.guardians[0];
    const upd = expectOk(
      await updatePatient(U.joice, {
        ...newPatient({ careStatus: "em_avaliacao" }),
        patientId: first.patientId,
        guardians: [
          {
            id: g0.id,
            fullName: "Responsável QA Editado",
            relationship: "mae",
            phone: null,
            email: null,
            cpf: null,
            isLegalGuardian: true,
            isFinancialGuardian: false,
          },
          {
            fullName: "Outro Responsável QA",
            relationship: "pai",
            phone: null,
            email: null,
            cpf: null,
            isLegalGuardian: false,
            isFinancialGuardian: true,
          },
        ],
      }),
    );
    expect(upd.careStatus).toBe("em_avaliacao");
    expect(upd.guardians).toHaveLength(2);
    expect(upd.guardians.find((g) => g.id === g0.id)!.cpfMasked).toBe("***.***.*89-01");

    // remove o primeiro: vira arquivado
    const other = upd.guardians.find((g) => g.id !== g0.id)!;
    const upd2 = expectOk(
      await updatePatient(U.joice, {
        ...newPatient(),
        patientId: first.patientId,
        guardians: [
          {
            id: other.id,
            fullName: other.fullName,
            relationship: "pai",
            isLegalGuardian: true,
            isFinancialGuardian: true,
          },
        ],
      }),
    );
    expect(upd2.guardians.map((g) => g.id)).toEqual([other.id]);

    // equipe: só coordenação; billing não pode ser da equipe
    expectErr(
      await setCareTeam(U.joice, {
        clinicId: CLINIC,
        patientId: first.patientId,
        memberUserId: U.lucas,
        careRole: "at",
        specialty: "aba",
      }),
      "sem_acesso",
    );
    expectErr(
      await setCareTeam(U.renata, {
        clinicId: CLINIC,
        patientId: first.patientId,
        memberUserId: U.claudia,
        careRole: "terapeuta",
      }),
      "dados_invalidos",
    );
    expectErr(
      await setCareTeam(U.renata, {
        clinicId: CLINIC,
        patientId: first.patientId,
        memberUserId: U.qaCoord,
        careRole: "terapeuta",
      }),
      "nao_encontrado",
    );
    const ct = expectOk(
      await setCareTeam(U.renata, {
        clinicId: CLINIC,
        patientId: first.patientId,
        memberUserId: U.lucas,
        careRole: "at",
        specialty: "aba",
      }),
    );
    expect(ct.endsOn).toBeNull();
    expect(expectOk(await listPatients(U.lucas, { clinicId: CLINIC })).map((p) => p.id)).toContain(
      first.patientId,
    );
    expectOk(await endCareTeam(U.renata, { clinicId: CLINIC, careTeamId: ct.id }));
    const afterEnd = expectOk(
      await getPatient(U.renata, { clinicId: CLINIC, patientId: first.patientId }),
    );
    expect(afterEnd.careTeam.find((t) => t.id === ct.id)!.endsOn).not.toBeNull();

    // arquivar: só coordenação; some da lista padrão e aparece em archived
    expectErr(
      await archivePatient(U.joice, {
        clinicId: CLINIC,
        patientId: first.patientId,
        reason: "teste QA",
      }),
      "sem_acesso",
    );
    for (const id of [first.patientId, second.patientId]) {
      const a = expectOk(
        await archivePatient(U.renata, {
          clinicId: CLINIC,
          patientId: id,
          reason: "limpeza do teste QA",
        }),
      );
      expect(a.cancelledFutureSessions).toBe(0);
    }
    const active = expectOk(await listPatients(U.joice, { clinicId: CLINIC }));
    expect(active.map((p) => p.id)).not.toContain(first.patientId);
    const archived = expectOk(
      await listPatients(U.joice, { clinicId: CLINIC, archived: true, q: `QA ${stamp}` }),
    );
    expect(archived.map((p) => p.id).sort()).toEqual([first.patientId, second.patientId].sort());
  }, 60_000);

  it("equipe: recepção lista membros; Renata não muda o próprio papel; terapeuta não lista", async () => {
    const members = expectOk(await listClinicMembers(U.joice, { clinicId: CLINIC }));
    expect(members.length).toBeGreaterThanOrEqual(8);
    expectErr(await listClinicMembers(U.bianca, { clinicId: CLINIC }), "sem_acesso");
    expectErr(
      await updateClinicMember(U.renata, { clinicId: CLINIC, userId: U.renata, role: "therapist" }),
      "sem_acesso",
    );
    expectErr(
      await updateClinicMember(U.joice, { clinicId: CLINIC, userId: U.bianca, specialty: "fono" }),
      "sem_acesso",
    );
    // alteração sem efeito real (mesma especialidade) funciona e devolve a visão
    const b = expectOk(
      await updateClinicMember(U.renata, { clinicId: CLINIC, userId: U.bianca, specialty: "fono" }),
    );
    expect(b.role).toBe("therapist");
    expect(b.specialty).toBe("fono");
    const { data: still } = await db
      .from("clinic_members")
      .select("role")
      .eq("clinic_id", CLINIC)
      .eq("user_id", U.renata)
      .single();
    expect(still?.role).toBe("coordinator");
  });
});
