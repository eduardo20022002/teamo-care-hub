// Seed da demo da integração 2 (doc 66 N-04), só no TEAmo - Dev.
// Roda com DEV_SEED_INT2=1 e a URL do Dev; fora disso é pulado.
// Passa pelas regras reais do servidor (scheduleSessions, createLinkInvite,
// acceptLinkInvite com o consentimento do S4), como a tela faria:
//  - Criança QA Duda (Clínica QA) ganha a responsável qa-familia-3 (legal e
//    financeira), as sessões antigas dela (sexta às 11h) passam a apontar para
//    o paciente, e o vínculo com a família nasce com "vinculo_clinica" consentida.
// Idempotente: o que já existe não é recriado.
import { describe, expect, it } from "vitest";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { db } from "@/server/clinic/access.server";
import { scheduleSessions } from "@/server/clinic/agenda.service";
import { listFamilyClinicSessions } from "@/server/clinic/family.service";
import {
  acceptLinkInvite,
  createLinkInvite,
  getFamilyLinkInvite,
} from "@/server/clinic/links.service";
import { addDaysISO, todayISODate } from "@/lib/date";

const RUN =
  process.env.DEV_SEED_INT2 === "1" &&
  (process.env.SUPABASE_URL ?? "").includes("lrbpuznfwqzhqudptnyj");

const CLINICA_QA = "4988e57a-c716-432c-a322-42c5434352d4";
const DUDA_PACIENTE = "2fc62f28-11c9-4604-aacf-2df3555e1b1f";
const EMAILS = {
  coord: "qa-coordenacao@example.com",
  familia: "qa-familia-3@example.com",
  terapeuta: "qa-terapeuta-1@example.com",
};

describe.skipIf(!RUN)("seed da demo INT-2 (Dev)", { timeout: 120_000 }, () => {
  it("Duda: responsável, sessões das 11h e vínculo com consentimento", async () => {
    const { data: list, error } = await supabaseAdmin.auth.admin.listUsers({ perPage: 1000 });
    if (error) throw error;
    const id = (email: string) => {
      const u = list.users.find((x) => x.email === email);
      if (!u) throw new Error(`conta QA ausente: ${email}`);
      return u.id;
    };
    const coord = id(EMAILS.coord);
    const familia = id(EMAILS.familia);
    const terapeuta = id(EMAILS.terapeuta);

    // Responsável legal e financeira.
    let { data: g } = await db
      .from("patient_guardians")
      .select("id")
      .eq("patient_id", DUDA_PACIENTE)
      .eq("clinic_id", CLINICA_QA)
      .eq("email", EMAILS.familia)
      .is("archived_at", null)
      .maybeSingle();
    if (!g) {
      const ins = await db
        .from("patient_guardians")
        .insert({
          clinic_id: CLINICA_QA,
          patient_id: DUDA_PACIENTE,
          full_name: "Lourdes QA",
          relationship: "avo",
          email: EMAILS.familia,
          is_legal_guardian: true,
          is_financial_guardian: true,
          created_by: coord,
        })
        .select("id")
        .single();
      if (ins.error) throw ins.error;
      g = ins.data;
    }
    const guardianId = (g as { id: string }).id;

    // Doc 66 N-04: as sessões da Duda (sexta às 11h) vieram da Release 1 só com
    // patient_name, sem patient_id; a leitura da família vai por patient_id +
    // vínculo, então a agenda dela ficava vazia. Liga as sessões ao paciente.
    const { error: bErr } = await db
      .from("clinic_sessions")
      .update({ patient_id: DUDA_PACIENTE })
      .eq("clinic_id", CLINICA_QA)
      .eq("patient_name", "Criança QA Duda")
      .is("patient_id", null);
    if (bErr) throw bErr;
    await db
      .from("clinic_recurring_schedules")
      .update({ patient_id: DUDA_PACIENTE })
      .eq("clinic_id", CLINICA_QA)
      .eq("patient_name", "Criança QA Duda")
      .is("patient_id", null);

    // Sem sessão futura? Agenda às 11h pelo caminho da tela.
    const hoje = todayISODate();
    const { count } = await db
      .from("clinic_sessions")
      .select("id", { count: "exact", head: true })
      .eq("patient_id", DUDA_PACIENTE)
      .gte("session_date", hoje)
      .eq("status", "agendada");
    if (!count) {
      const { data: sala } = await db
        .from("clinic_rooms")
        .select("id")
        .eq("clinic_id", CLINICA_QA)
        .order("name")
        .limit(1)
        .single();
      const r = await scheduleSessions(coord, {
        clinicId: CLINICA_QA,
        patientId: DUDA_PACIENTE,
        therapistUserId: terapeuta,
        specialty: "fono",
        location: "clinica",
        roomId: (sala as { id: string }).id,
        sessionType: "terapeutica",
        durationMinutes: 50,
        startsOn: hoje,
        startTime: "11:00",
        weekdays: [1, 2, 3, 4, 5],
        weeks: 2,
        coverage: { status: "auto" },
      });
      if (!r.ok) throw new Error(`agendar: ${r.error} ${r.message}`);
      expect(r.data.created).toBeGreaterThan(0);
    }

    // Vínculo com a família (convite + aceite com consentimento do S4).
    const { data: ativo } = await db
      .from("patient_child_links")
      .select("id")
      .eq("patient_id", DUDA_PACIENTE)
      .eq("status", "ativo")
      .limit(1);
    if (!(ativo ?? []).length) {
      const inv = await createLinkInvite(coord, {
        clinicId: CLINICA_QA,
        patientId: DUDA_PACIENTE,
        guardianId,
      });
      if (!inv.ok) throw new Error(`convite: ${inv.error} ${inv.message}`);
      const token = inv.data.url.split("/convite-familia/")[1];
      const lookup = async (uid: string) => (uid === familia ? EMAILS.familia : null);
      const view = await getFamilyLinkInvite(token, familia, lookup);
      if (!view.ok || !view.data.term) throw new Error("convite sem termo");
      const { data: kids } = await db
        .from("children")
        .select("id")
        .eq("user_id", familia)
        .ilike("name", "%Duda%")
        .limit(1);
      const childId = (kids as { id: string }[] | null)?.[0]?.id;
      if (!childId) throw new Error("criança Duda da família ausente");
      const link = await acceptLinkInvite(
        familia,
        EMAILS.familia,
        {
          token,
          childChoice: { mode: "existente", childId },
          termVersion: view.data.term.version,
          termSha256: view.data.term.sha256,
          purposes: [
            { id: "vinculo_clinica", granted: true },
            { id: "vinculo_clinica_plano", granted: false },
          ],
          guardianDeclaration: true,
        },
        null,
        "seed-int2",
      );
      if (!link.ok) throw new Error(`aceite: ${link.error} ${link.message}`);
    }

    // N-04: a família passa a ver as sessões das 11h da Duda.
    const vis = await listFamilyClinicSessions(familia, { from: hoje, to: addDaysISO(hoje, 30) });
    if (!vis.ok) throw new Error(`leitura da família: ${vis.error} ${vis.message}`);
    const onze = vis.data.filter((x) => x.startTime.startsWith("11:00"));
    console.log(`N-04: ${vis.data.length} sessões da clínica visíveis; às 11h: ${onze.map((x) => x.date).join(", ")}`);
    expect(onze.length).toBeGreaterThan(0);
  });
});
