// M7 · regressão de isolamento entre clínicas: cada ServerFn que recebe IDs do
// cliente precisa chamar a guarda certa ANTES de ler/gravar com service_role.
// Teste estático (lê o código-fonte) para não depender do runtime do TanStack
// Start; o comportamento das guardas é coberto em clinic-tenant-guards.test.ts e
// no banco em supabase/tests/clinic_cross_tenant_test.sql.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";

const src = (f: string) =>
  readFileSync(fileURLToPath(new URL(`../${f}`, import.meta.url)), "utf8");

function handler(file: string, name: string): string {
  const code = src(file);
  const start = code.indexOf(`export const ${name} `);
  expect(start, `${name} não encontrado em ${file}`).toBeGreaterThan(-1);
  const next = code.indexOf("export const ", start + 1);
  return code.slice(start, next === -1 ? undefined : next);
}

const cases: Array<[issue: string, file: string, fn: string, must: Array<string | RegExp>]> = [
  ["#11", "clinic-evaluation.functions.ts", "sendForm2Server",
    ["getClinicMembership(data.clinicId", /from\("queue_entries"\)[\s\S]{0,160}\.eq\("clinic_id", data\.clinicId\)/]],
  ["#11", "clinic-evaluation.functions.ts", "sendForm3Server",
    ["getClinicMembership(data.clinicId", /from\("queue_entries"\)[\s\S]{0,160}\.eq\("clinic_id", data\.clinicId\)/]],
  ["#14", "clinic-evaluation.functions.ts", "createEvaluationReportServer",
    ["queueEntryBelongsToClinic(data.queueEntryId, data.clinicId)", '.eq("clinic_id", data.clinicId)']],
  ["#14", "clinic-evaluation.functions.ts", "generateEvaluationPdfServer",
    ['.eq("clinic_id", report.clinic_id)', "escapeHtml(entry?.child_name", "escapeHtml(entry?.responsavel_nome"]],
  ["#12", "clinic-financial.functions.ts", "getAuthorizationDetailServer",
    ['.eq("clinic_id", data.clinicId)']],
  ["#15", "clinic-financial.functions.ts", "createInsuranceAuthorizationServer",
    ["patientProfileBelongsToClinic(data.patientProfileId, data.clinicId)"]],
  ["#15", "clinic-financial.functions.ts", "createPaymentRecordServer",
    ["patientProfileBelongsToClinic(data.patientProfileId, data.clinicId)"]],
  ["#13", "clinic-groups.functions.ts", "addGroupMemberServer",
    [/from\("patient_profiles"\)[\s\S]{0,260}\.eq\("clinic_id", group\.clinic_id\)/]],
  ["#110", "clinic-agenda.functions.ts", "listClinicRoomsServer",
    ["getClinicMembership(data.clinicId, userId)"]],
  ["#31", "clinic-agenda.functions.ts", "createRecurringScheduleServer",
    ["queueEntryBelongsToClinic(data.queueEntryId, data.clinicId)", "roomBelongsToClinic(data.roomId, data.clinicId)",
     "userBelongsToClinic(data.therapistUserId, data.clinicId)",
     /\.update\(\{ status: "agendado" \}\)[\s\S]{0,120}\.eq\("clinic_id", data\.clinicId\)/]],
  ["#30", "clinic-agenda.functions.ts", "generateSessionsServer",
    ["getScheduleClinicId(data.scheduleId)", "getClinicMembership(scheduleClinicId, userId)"]],
];

describe("isolamento entre clínicas nas ServerFns", () => {
  it.each(cases)("%s %s/%s chama a guarda", (_issue, file, fn, must) => {
    const body = handler(file, fn);
    for (const m of must) {
      if (typeof m === "string") expect(body).toContain(m);
      else expect(body).toMatch(m);
    }
  });

  it.each(["clinic-evaluation.functions.ts", "clinic-groups.functions.ts"])(
    "%s lê o usuário de context.userId (o middleware não injeta context.user)",
    (file) => {
      expect(src(file)).not.toContain("context.user.id");
    },
  );
});
