// R4-D · Convênio da fatia 1: regras puras (V05-V07, saldo, marcos 30/15/7,
// alertas sem duplicar) e ligação das ServerFns (papel, clínica, GET sem escrita).
// O comportamento no banco está em supabase/tests/r4d_convenio_saldo_test.sql.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";
import {
  alertMilestone,
  buildInsuranceAlerts,
  daysBetween,
  formatSaldo,
  mapBalanceRow,
  maskPassword,
  insuranceErrorMessage,
  ownSlot,
  passwordAccess,
  pickAuthorization,
  planCoverage,
  sessionsToMoveOnRenewal,
  uncoveredMessage,
  validateAuthorizationInput,
  type CandidateAuthorization,
  type StoredAlertRow,
} from "../clinic-insurance.rules";
import type { AuthorizationBalance } from "@/types/clinic-financial";

const CLINIC = "c-a";
const OTHER_CLINIC = "c-b";
const DAVI = "p-davi";
const TODAY = "2026-11-27";

function cand(
  p: Partial<CandidateAuthorization> & { authorizationId: string },
): CandidateAuthorization {
  return {
    specialty: "fono",
    validFrom: "2026-10-25",
    validUntil: "2026-12-15",
    sessionsRemaining: 5,
    sessionsAuthorized: 8,
    clinicId: CLINIC,
    patientId: DAVI,
    status: "ativa",
    ...p,
    // sem agendadas, as vagas são o saldo (os casos de D2 informam as duas coisas)
    remainingAfterScheduled: p.remainingAfterScheduled ?? p.sessionsRemaining ?? 5,
  };
}

function bal(p: Partial<AuthorizationBalance> & { authorizationId: string }): AuthorizationBalance {
  return {
    patientId: DAVI,
    specialty: "fono",
    insurancePlan: "Saúde Alfa QA",
    validFrom: "2026-10-25",
    validUntil: "2027-01-31",
    status: "ativa",
    renewalOf: null,
    renewedBy: null,
    sessionsAuthorized: 8,
    sessionsDone: 3,
    sessionsRemaining: 5,
    sessionsOver: 0,
    sessionsScheduled: 2,
    sessionsScheduled14d: 2,
    remainingAfterScheduled: 3,
    daysToExpiry: 65,
    situation: "normal",
    legacyDivergent: false,
    passwordMasked: null,
    hasPassword: false,
    canRevealPassword: false,
    ...p,
  };
}

const session = (date: string, specialty: "fono" | "aba" | "to" = "fono") => ({
  clinicId: CLINIC,
  patientId: DAVI,
  specialty,
  date,
});

describe("cadastro da autorização (F1-05)", () => {
  it("aceita um cadastro completo", () => {
    expect(
      validateAuthorizationInput({
        specialty: "fono",
        authorizationNumber: "QA-1",
        validFrom: "2026-11-01",
        validUntil: "2026-12-15",
        sessionsAuthorized: 8,
      }),
    ).toEqual([]);
  });
  it("recusa validade antes do início e quantidade <= 0, explicando", () => {
    const e = validateAuthorizationInput({
      specialty: "fono",
      authorizationNumber: "QA-1",
      validFrom: "2026-12-15",
      validUntil: "2026-11-01",
      sessionsAuthorized: 0,
    });
    expect(e).toContain("A validade não pode ser antes da data de início.");
    expect(e).toContain("A quantidade de sessões precisa ser maior que zero.");
  });
  it("exige a terapia (uma autorização por especialidade)", () => {
    expect(
      validateAuthorizationInput({
        specialty: null,
        authorizationNumber: "QA-1",
        validFrom: "2026-11-01",
        validUntil: "2026-12-15",
        sessionsAuthorized: 8,
      }),
    ).toContain("Escolha a terapia desta autorização.");
  });
});

describe("ligação sessão-senha (F1-06, V05-V07)", () => {
  it("liga sozinho quando há uma só senha válida da terapia", () => {
    const r = pickAuthorization(
      [
        cand({ authorizationId: "fono" }),
        cand({
          authorizationId: "aba",
          specialty: "aba",
          sessionsAuthorized: 40,
          sessionsRemaining: 40,
        }),
      ],
      session("2026-12-02"),
    );
    expect(r).toEqual({
      kind: "coberta",
      authorizationId: "fono",
      remainingBefore: 5,
      authorized: 8,
    });
  });
  it("duas senhas válidas da mesma terapia: pede escolha, não adivinha", () => {
    const r = pickAuthorization(
      [cand({ authorizationId: "f1" }), cand({ authorizationId: "f2" })],
      session("2026-12-02"),
    );
    expect(r.kind).toBe("escolher");
    if (r.kind === "escolher")
      expect(r.options.map((o) => o.authorizationId)).toEqual(["f1", "f2"]);
  });
  it("senha de outra clínica nunca é usada", () => {
    expect(
      pickAuthorization(
        [cand({ authorizationId: "x", clinicId: OTHER_CLINIC })],
        session("2026-12-02"),
      ).kind,
    ).toBe("sem_autorizacao");
  });
  it("senha de outra criança nunca é usada", () => {
    expect(
      pickAuthorization([cand({ authorizationId: "x", patientId: "outra" })], session("2026-12-02"))
        .kind,
    ).toBe("sem_autorizacao");
  });
  it("V06: data depois da validade vira 'fora da validade' com a data final", () => {
    const r = pickAuthorization([cand({ authorizationId: "fono" })], session("2026-12-20"));
    expect(r).toEqual({ kind: "fora_da_validade", lastValidUntil: "2026-12-15", options: [] });
  });
  it("V05: sem nenhuma senha da terapia", () => {
    expect(
      pickAuthorization([cand({ authorizationId: "aba", specialty: "aba" })], session("2026-12-02"))
        .kind,
    ).toBe("sem_autorizacao");
  });
  it("senha negada ou pedida não cobre", () => {
    expect(
      pickAuthorization([cand({ authorizationId: "n", status: "negada" })], session("2026-12-02"))
        .kind,
    ).toBe("sem_autorizacao");
  });
  it("V07: Davi com 8 de 8 usadas, a 9ª fica acima do autorizado", () => {
    const r = pickAuthorization(
      [cand({ authorizationId: "fono", sessionsRemaining: 0 })],
      session("2026-12-02"),
    );
    expect(r).toEqual({ kind: "acima_do_autorizado", authorizationId: "fono", authorized: 8 });
  });
});

describe("agendamento em lote (T8)", () => {
  const dates = ["2026-12-02", "2026-11-28", "2026-12-09", "2026-12-16", "2026-12-23"];
  it("consome o saldo na projeção, em ordem de data", () => {
    const r = planCoverage(
      [cand({ authorizationId: "fono", sessionsRemaining: 2 })],
      { clinicId: CLINIC, patientId: DAVI, specialty: "fono" },
      dates,
    );
    expect(r.map((x) => x.date)).toEqual([
      "2026-11-28",
      "2026-12-02",
      "2026-12-09",
      "2026-12-16",
      "2026-12-23",
    ]);
    expect(r.map((x) => x.pick.kind)).toEqual([
      "coberta",
      "coberta",
      "acima_do_autorizado",
      "fora_da_validade",
      "fora_da_validade",
    ]);
  });
  it("monta o aviso 'Sem cobertura' com as datas e as cobertas", () => {
    const r = planCoverage(
      [cand({ authorizationId: "fono", sessionsRemaining: 2 })],
      { clinicId: CLINIC, patientId: DAVI, specialty: "fono" },
      dates,
    );
    const w = uncoveredMessage(r, "fono")!;
    expect(w.title).toBe("A liberação do plano não cobre todas as sessões");
    expect(w.coveredCount).toBe(2);
    expect(w.uncoveredDates).toEqual(["2026-12-09", "2026-12-16", "2026-12-23"]);
    expect(w.text).toContain("O plano liberou 8 sessões de Fonoaudiologia.");
    expect(w.text).toContain("15/12/2026");
  });
  it("sem nenhuma autorização: título próprio", () => {
    const r = planCoverage([], { clinicId: CLINIC, patientId: DAVI, specialty: "fono" }, [
      "2026-12-02",
    ]);
    expect(uncoveredMessage(r, "fono")!.title).toBe(
      "Esta criança não tem liberação do plano cadastrada",
    );
  });
  it("tudo coberto: sem aviso", () => {
    const r = planCoverage(
      [cand({ authorizationId: "fono" })],
      { clinicId: CLINIC, patientId: DAVI, specialty: "fono" },
      ["2026-12-02"],
    );
    expect(uncoveredMessage(r, "fono")).toBeNull();
  });
  it("duas senhas válidas não viram 'sem cobertura' (a tela pede escolha)", () => {
    const r = planCoverage(
      [cand({ authorizationId: "f1" }), cand({ authorizationId: "f2" })],
      { clinicId: CLINIC, patientId: DAVI, specialty: "fono" },
      ["2026-12-02"],
    );
    expect(r[0].pick.kind).toBe("escolher");
    expect(uncoveredMessage(r, "fono")).toBeNull();
  });
});

describe("alertas do Hoje (F1-07)", () => {
  it("marcos 30/15/7 iguais aos do banco", () => {
    expect([31, 30, 16, 15, 8, 7, 0, -1].map(alertMilestone)).toEqual([
      null,
      "vence_30",
      "vence_30",
      "vence_15",
      "vence_15",
      "vence_7",
      "vence_7",
      null,
    ]);
  });

  const stored: StoredAlertRow[] = [
    {
      id: "s1",
      authorization_id: "to",
      patient_id: DAVI,
      kind: "vence_30",
      due_date: "2026-12-07",
      resolved_at: null,
    },
    {
      id: "s2",
      authorization_id: "to",
      patient_id: DAVI,
      kind: "vence_15",
      due_date: "2026-12-07",
      resolved_at: null,
    },
    {
      id: "s3",
      authorization_id: "fono",
      patient_id: DAVI,
      kind: "saldo_esgotado",
      due_date: "2027-01-31",
      resolved_at: null,
    },
  ];
  const balances = [
    bal({ authorizationId: "to", specialty: "to", validUntil: "2026-12-07", sessionsRemaining: 3 }),
    bal({ authorizationId: "fono", sessionsDone: 9, sessionsRemaining: 0, sessionsOver: 1 }),
    bal({
      authorizationId: "aba",
      specialty: "aba",
      sessionsAuthorized: 40,
      sessionsRemaining: 1,
      sessionsScheduled14d: 4,
    }),
  ];
  const input = {
    stored,
    balances,
    unlinkedDone: [
      { sessionId: "sx", patientId: DAVI, specialty: "to" as const, date: "2026-11-20" },
    ],
    patientNames: { [DAVI]: "Davi Q." },
    today: TODAY,
  };

  it("um alerta por caso: vencimento só no marco mais recente, saldo, saldo curto e sessão sem senha", () => {
    const a = buildInsuranceAlerts(input);
    expect(a.map((x) => x.key).sort()).toEqual([
      "saldo:aba",
      "saldo:fono",
      "sessao:sx",
      "vence:to",
    ]);
    expect(a.find((x) => x.key === "vence:to")!.storedId).toBe("s2");
    expect(a.find((x) => x.key === "vence:to")!.title).toBe(
      "Davi Q.: autorização de Terapia ocupacional vence em 10 dias",
    );
    expect(a.find((x) => x.key === "saldo:fono")!.actionLabel).toBe("Renovar");
    expect(a.find((x) => x.key === "sessao:sx")!.actionLabel).toBe("Ligar autorização");
  });
  it("abrir a tela duas vezes devolve a mesma lista (sem duplicar)", () => {
    expect(buildInsuranceAlerts(input)).toEqual(buildInsuranceAlerts(input));
  });
  it("senha renovada não gera alerta; tarefa resolvida some", () => {
    const a = buildInsuranceAlerts({
      ...input,
      stored: [
        ...stored.slice(0, 2).map((s) => ({ ...s, resolved_at: "2026-11-27T10:00:00Z" })),
        stored[2],
      ],
      balances: [
        bal({
          authorizationId: "to",
          specialty: "to",
          validUntil: "2026-12-07",
          renewedBy: "to-2",
        }),
        balances[1],
      ],
      unlinkedDone: [],
    });
    expect(a.map((x) => x.key)).toEqual(["saldo:fono"]);
  });
  it("calcula o vencimento na hora quando o job ainda não rodou, sem gravar", () => {
    const a = buildInsuranceAlerts({
      stored: [],
      balances: [bal({ authorizationId: "to", specialty: "to", validUntil: "2026-12-03" })],
      unlinkedDone: [],
      patientNames: {},
      today: TODAY,
    });
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ kind: "vence_7", storedId: null, severity: "urgente" });
  });
  it("vencimento acima de 15 dias não aparece no Hoje antes do job", () => {
    expect(
      buildInsuranceAlerts({
        stored: [],
        balances: [bal({ authorizationId: "to", validUntil: "2026-12-20" })],
        unlinkedDone: [],
        patientNames: {},
        today: TODAY,
      }),
    ).toEqual([]);
  });
  it("sessão sem senha só alerta se a clínica tem senha ativa", () => {
    const a = buildInsuranceAlerts({
      stored: [],
      balances: [],
      unlinkedDone: [{ sessionId: "s", patientId: DAVI, specialty: "fono", date: "2026-11-20" }],
      patientNames: {},
      today: TODAY,
    });
    expect(a).toEqual([]);
  });
  it("nenhum texto de alerta tem senha, guia ou valor em reais", () => {
    const txt = JSON.stringify(buildInsuranceAlerts(input));
    expect(txt).not.toMatch(/R\$|guia|senha/i);
  });
});

describe("apresentação", () => {
  it("saldo em texto simples", () => {
    expect(formatSaldo(5, 8)).toBe("5 de 8 restantes");
    expect(formatSaldo(-1, 8)).toBe("0 de 8 restantes");
  });
  it("senha mascarada, nunca inteira", () => {
    expect(maskPassword("QASENHA03")).toBe("****HA03");
    expect(maskPassword("1234")).toBe("****");
    expect(maskPassword(null)).toBeNull();
  });
  it("dias entre datas civis, sem fuso", () => {
    expect(daysBetween("2026-11-27", "2026-12-07")).toBe(10);
    expect(daysBetween("2026-12-31", "2027-01-01")).toBe(1);
  });
  it("linha da view vira o tipo da tela sem carregar a senha em claro", () => {
    const b = mapBalanceRow(
      {
        authorization_id: "a",
        patient_id: "p",
        specialty: "fono",
        valid_from: "2026-10-25",
        valid_until: "2026-12-07",
        status: "ativa",
        sessions_authorized: 8,
        sessions_done: 8,
        sessions_remaining: 0,
        sessions_over: 0,
        sessions_scheduled: 2,
        sessions_scheduled_14d: 2,
        remaining_after_scheduled: -2,
        days_to_expiry: 10,
        situation: "esgotada",
        legacy_divergent: false,
      },
      "QASENHA03",
      "final",
    );
    expect(b.sessionsRemaining).toBe(0);
    expect(b.passwordMasked).toBe("****HA03");
    expect(JSON.stringify(b)).not.toContain("QASENHA03");
  });
});

// ─── Ligação das ServerFns (teste estático, como clinic-tenant-wiring) ───────
const src = (f: string) => readFileSync(fileURLToPath(new URL(`../${f}`, import.meta.url)), "utf8");
function handler(file: string, name: string): string {
  const code = src(file);
  const start = code.indexOf(`export const ${name} `);
  expect(start, `${name} não encontrado em ${file}`).toBeGreaterThan(-1);
  const next = code.indexOf("export const ", start + 1);
  return code.slice(start, next === -1 ? undefined : next);
}

describe("ServerFns do convênio: papel, clínica e GET sem escrita", () => {
  const F = "clinic-insurance.functions.ts";
  it.each([
    ["createAuthorizationServer", "ROLES.write"],
    ["renewAuthorizationServer", "ROLES.write"],
    ["linkSessionAuthorizationServer", "ROLES.link"],
    ["decideSessionCoverageServer", "ROLES.link"],
    ["suggestSessionCoverageServer", "ROLES.link"],
    ["getInsuranceAlertsServer", "ROLES.alerts"],
    ["resolveInsuranceAlertServer", "ROLES.alerts"],
    ["getAuthorizationHistoryServer", "ROLES.alerts"],
    ["revealAuthorizationPasswordServer", "ROLES.revealPassword"],
    ["listFinancialGuardiansServer", "ROLES.link"],
  ])("%s exige o papel certo (%s)", (fn, roles) => {
    expect(handler(F, fn)).toContain(`roleIn(data.clinicId, context.userId, ${roles})`);
  });
  it("papéis: cadastro só coordenação e faturamento; alertas não vão para a recepção", () => {
    const code = src(F);
    expect(code).toMatch(/write: \["coordinator", "billing"\]/);
    expect(code).toMatch(/alerts: \["coordinator", "billing"\]/);
    expect(code).toMatch(/link: \["coordinator", "receptionist"\]/);
  });
  it("toda escrita em sessão filtra pela clínica do vínculo", () => {
    for (const fn of ["linkSessionAuthorizationServer", "decideSessionCoverageServer"]) {
      expect(handler(F, fn)).toMatch(
        /from\("clinic_sessions"\)[\s\S]{0,400}\.eq\("clinic_id", data\.clinicId\)/,
      );
    }
  });
  it("renovar cria linha nova com renewal_of (nada sobrescrito)", () => {
    const h = handler(F, "renewAuthorizationServer");
    expect(h).toContain("renewal_of: prev.id");
    expect(h).toMatch(/\.insert\(/);
    expect(h).not.toMatch(/sessions_used/);
  });
  it("getInsuranceAlertsServer é só leitura", () => {
    const h = handler(F, "getInsuranceAlertsServer");
    expect(h).not.toMatch(/\.insert\(|\.update\(|\.upsert\(|\.delete\(|\.rpc\(/);
  });
  it("o GET antigo de alertas não grava mais (defeito da IA de Produto)", () => {
    const h = handler("clinic-financial.functions.ts", "getAuthorizationAlertsServer");
    expect(h).not.toMatch(/\.insert\(|clinic_form_tokens|clinic_communications/);
  });
  it("D2: um caminho só de renovação (os antigos foram removidos)", () => {
    const fin = src("clinic-financial.functions.ts");
    expect(fin).not.toContain("export const completeAuthorizationRenewalServer");
    expect(fin).not.toContain("export const startAuthorizationRenewalServer");
  });
  it("D2: renovar não encerra a anterior e não tem início 'hoje'", () => {
    const h = handler(F, "renewAuthorizationServer");
    expect(h).not.toMatch(/status: "encerrada"/);
    expect(h).not.toMatch(/closePrevious/);
    expect(h).not.toMatch(/todayISODate\(\)/);
    expect(h).toContain("sessionsToMoveOnRenewal(");
    expect(h).toContain("password: z.string().trim().min(1");
  });
  it("D2: particular passa pela função do banco, com aceite", () => {
    const h = handler(F, "decideSessionCoverageServer");
    expect(h).toContain('db.rpc("record_private_session_agreement"');
    expect(h).toContain("guardianId: z.string().uuid()");
    expect(h).toContain("channel: z.enum(PRIVATE_AGREEMENT_CHANNELS)");
    expect(h).not.toContain("familyAgreed");
  });
  it("D2: 'Mostrar' a senha audita cada clique, sem o valor, e só devolve se auditou", () => {
    const h = handler(F, "revealAuthorizationPasswordServer");
    expect(h).toContain('"insurance_authorization_password_revealed"');
    expect(h).toMatch(
      /metadata: \{ clinicId: data\.clinicId, authorizationId: data\.authorizationId \}/,
    );
    expect(h).toMatch(/if \(auditError\) return \{ ok: false/);
    expect(src(F)).toMatch(/revealPassword: \["coordinator", "billing"\]/);
  });
  it("D2: mensagem do banco nunca vai crua para a tela", () => {
    for (const f of [F, "clinic-financial.functions.ts"]) {
      expect(src(f)).not.toMatch(/error:\s*\w*[eE]rror\.message/);
    }
  });
  it("a senha nunca é devolvida em claro", () => {
    expect(src(F)).not.toMatch(/password:\s*(a|r|row|b)\.password/);
    expect(src(F)).toContain("mapBalanceRow(r, pw.get(");
  });
});

// ─── R4-D2 · ajustes da revisão de negócio ───────────────────────────────────
describe("D2 · cobertura conta realizadas e agendadas (P1-2)", () => {
  // 8 liberadas, 3 feitas, 5 marcadas: saldo 5, vagas 0.
  const fono = () =>
    cand({ authorizationId: "fono", sessionsRemaining: 5, remainingAfterScheduled: 0 });
  it("a 9ª não é coberta", () => {
    expect(pickAuthorization([fono()], session("2026-12-10"))).toEqual({
      kind: "acima_do_autorizado",
      authorizationId: "fono",
      authorized: 8,
    });
  });
  it("no lote, a 9ª e as seguintes ficam sem cobertura e geram aviso", () => {
    const r = planCoverage([fono()], { clinicId: CLINIC, patientId: DAVI, specialty: "fono" }, [
      "2026-12-10",
      "2026-12-11",
    ]);
    expect(r.map((x) => x.pick.kind)).toEqual(["acima_do_autorizado", "acima_do_autorizado"]);
    expect(uncoveredMessage(r, "fono")!.uncoveredDates).toEqual(["2026-12-10", "2026-12-11"]);
  });
  it("com 2 vagas, o lote de 3 cobre 2 e avisa da 3ª", () => {
    const r = planCoverage(
      [cand({ authorizationId: "fono", sessionsRemaining: 5, remainingAfterScheduled: 2 })],
      { clinicId: CLINIC, patientId: DAVI, specialty: "fono" },
      ["2026-12-01", "2026-12-02", "2026-12-03"],
    );
    expect(r.map((x) => x.pick.kind)).toEqual(["coberta", "coberta", "acima_do_autorizado"]);
  });
  it("ao ligar uma sessão já agendada na senha, ela não conta contra si mesma", () => {
    const self = { status: "agendada", date: "2026-12-05", authorizationId: "fono" };
    expect(ownSlot(self, "fono", TODAY)).toBe(-1);
    expect(ownSlot(self, "outra", TODAY)).toBe(0);
    expect(ownSlot({ ...self, coverageStatus: "particular" }, "fono", TODAY)).toBe(0);
    expect(ownSlot({ ...self, date: "2026-11-20" }, "fono", TODAY)).toBe(0);
    expect(pickAuthorization([fono()], session("2026-12-05"), { fono: -1 }).kind).toBe("coberta");
  });
});

describe("D2 · renovação não encerra a anterior (P1-3)", () => {
  const sessions = [
    { sessionId: "s1", date: "2026-12-20", status: "agendada", coverage: "coberta" },
    { sessionId: "s2", date: "2027-01-05", status: "agendada", coverage: "fora_da_validade" },
    { sessionId: "s3", date: "2026-12-28", status: "agendada", coverage: "acima_do_autorizado" },
    { sessionId: "s4", date: "2027-05-01", status: "agendada", coverage: "fora_da_validade" },
    { sessionId: "s5", date: "2026-12-10", status: "realizada", coverage: "coberta" },
  ];
  it("sessão que cabia na anterior fica nela; só as não cobertas no período novo mudam", () => {
    expect(sessionsToMoveOnRenewal(sessions, "2026-12-01", "2027-03-31")).toEqual(["s2", "s3"]);
  });
  it("início vem do formulário: período novo depois da anterior não puxa as de dezembro", () => {
    expect(sessionsToMoveOnRenewal(sessions, "2027-01-01", "2027-03-31")).toEqual(["s2"]);
  });
});

describe("D2 · senha por papel (§3.2)", () => {
  it("coordenação e faturamento: Mostrar; recepção: 4 últimos; terapeuta e família: nada", () => {
    expect(passwordAccess("coordinator")).toBe("revelar");
    expect(passwordAccess("billing")).toBe("revelar");
    expect(passwordAccess("receptionist")).toBe("final");
    for (const r of ["therapist", "at", "supervisor", "family", null]) {
      expect(passwordAccess(r)).toBe("nenhum");
    }
  });
  const row = {
    authorization_id: "a",
    patient_id: "p",
    valid_from: "2026-10-25",
    valid_until: "2026-12-07",
    status: "ativa",
  };
  it("terapeuta só sabe que existe senha", () => {
    const b = mapBalanceRow(row, "QASENHA03", "nenhum");
    expect(b.passwordMasked).toBeNull();
    expect(b.hasPassword).toBe(true);
    expect(b.canRevealPassword).toBe(false);
  });
  it("recepção vê os 4 últimos e não tem Mostrar", () => {
    const b = mapBalanceRow(row, "QASENHA03", "final");
    expect(b.passwordMasked).toBe("****HA03");
    expect(b.canRevealPassword).toBe(false);
  });
  it("coordenação vê mascarada e pode Mostrar; a senha inteira não vem na lista", () => {
    const b = mapBalanceRow(row, "QASENHA03", "revelar");
    expect(b.passwordMasked).toBe("****HA03");
    expect(b.canRevealPassword).toBe(true);
    expect(JSON.stringify(b)).not.toContain("QASENHA03");
  });
});

describe("D2 · erros do banco (§ Segurança)", () => {
  it("códigos conhecidos viram texto simples", () => {
    expect(insuranceErrorMessage({ message: "d2_plano_cobre" })).toContain(
      "O plano cobre esta sessão",
    );
    expect(insuranceErrorMessage({ message: "d2_responsavel" })).toContain(
      "responsável financeiro",
    );
  });
  it("texto do Postgres nunca passa", () => {
    const raw = 'duplicate key value violates unique constraint "x" DETAIL: Key (cpf)=(123)';
    expect(insuranceErrorMessage({ message: raw })).toBe(
      "Não conseguimos concluir agora. Nada foi alterado. Tente de novo.",
    );
    expect(insuranceErrorMessage(null)).not.toContain("null");
  });
});
