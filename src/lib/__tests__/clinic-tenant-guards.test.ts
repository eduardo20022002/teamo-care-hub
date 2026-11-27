// M7 · isolamento entre clínicas (#11 #12 #13 #14 #15 #30 #31 #110).
// Duas clínicas fictícias; toda referência da clínica B usada na clínica A
// precisa ser recusada.
import { describe, it, expect, vi } from "vitest";
import { createFakeSupabase } from "@/test/fake-supabase";

const A = "clinic-a";
const B = "clinic-b";
const db = createFakeSupabase({
  clinic_members: [
    { clinic_id: A, user_id: "coord-a", role: "coordinator", joined_at: "2026-01-01" },
    { clinic_id: A, user_id: "terapeuta-a", role: "therapist", joined_at: "2026-01-01" },
    { clinic_id: A, user_id: "convidado-a", role: "therapist", joined_at: null },
    { clinic_id: B, user_id: "terapeuta-b", role: "therapist", joined_at: "2026-01-01" },
  ],
  queue_entries: [
    { id: "fila-a", clinic_id: A },
    { id: "fila-b", clinic_id: B },
  ],
  patient_profiles: [
    { id: "paciente-a", clinic_id: A },
    { id: "paciente-b", clinic_id: B },
  ],
  clinic_rooms: [
    { id: "sala-a", clinic_id: A },
    { id: "sala-b", clinic_id: B },
  ],
  clinic_recurring_schedules: [{ id: "agenda-b", clinic_id: B }],
});

vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: db }));

const guards = await import("@/lib/clinic-tenant-guards.server");

describe("clinic-tenant-guards", () => {
  it("#11/#14/#31: entrada da fila de outra clínica é recusada", async () => {
    expect(await guards.queueEntryBelongsToClinic("fila-a", A)).toBe(true);
    expect(await guards.queueEntryBelongsToClinic("fila-b", A)).toBe(false);
  });

  it("#12/#13/#15: perfil de paciente de outra clínica é recusado", async () => {
    expect(await guards.patientProfileBelongsToClinic("paciente-a", A)).toBe(true);
    expect(await guards.patientProfileBelongsToClinic("paciente-b", A)).toBe(false);
  });

  it("sala de outra clínica é recusada", async () => {
    expect(await guards.roomBelongsToClinic("sala-a", A)).toBe(true);
    expect(await guards.roomBelongsToClinic("sala-b", A)).toBe(false);
  });

  it("terapeuta de outra clínica ou com convite pendente é recusado", async () => {
    expect(await guards.userBelongsToClinic("terapeuta-a", A)).toBe(true);
    expect(await guards.userBelongsToClinic("terapeuta-b", A)).toBe(false);
    expect(await guards.userBelongsToClinic("convidado-a", A)).toBe(false);
  });

  it("#30: resolve a clínica dona da agenda para checar o vínculo", async () => {
    expect(await guards.getScheduleClinicId("agenda-b")).toBe(B);
    expect(await guards.getScheduleClinicId("inexistente")).toBeNull();
  });

  it("escapa HTML vindo do formulário público (relatório de avaliação)", () => {
    expect(guards.escapeHtml('<img src=x onerror="a()">')).toBe("&lt;img src=x onerror=&quot;a()&quot;&gt;");
    expect(guards.escapeHtml(null)).toBe("");
  });
});
