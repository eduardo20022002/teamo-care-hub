// Guardas de isolamento de tenant para referências entre recursos de clínica.
//
// getClinicMembership (clinic-auth.server.ts) responde "o usuário é da clínica X?".
// Estas funções respondem a pergunta que faltava nas issues #11 #12 #13 #14 #15
// #31 #110: "o recurso que o cliente mandou (entrada da fila, perfil de paciente,
// sala, terapeuta, agenda) é mesmo da clínica X?". Todas as ServerFns usam
// service_role (ignora RLS), então essa checagem é a barreira da aplicação; a
// migração 20261126130000_clinic_cross_tenant_guards.sql repete a regra no banco.
//
// Server-only: importado apenas por *.functions.ts.
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import { getClinicMembership } from "@/lib/clinic-auth.server";

type ClinicScopedTable = "queue_entries" | "patient_profiles" | "clinic_rooms";

async function belongsToClinic(
  table: ClinicScopedTable,
  id: string,
  clinicId: string,
): Promise<boolean> {
  const { data } = await (supabaseAdmin as any)
    .from(table)
    .select("id")
    .eq("id", id)
    .eq("clinic_id", clinicId)
    .maybeSingle();
  return !!data;
}

/** A entrada da fila de espera pertence à clínica? */
export function queueEntryBelongsToClinic(queueEntryId: string, clinicId: string) {
  return belongsToClinic("queue_entries", queueEntryId, clinicId);
}

/** O perfil de paciente pertence à clínica? */
export function patientProfileBelongsToClinic(patientProfileId: string, clinicId: string) {
  return belongsToClinic("patient_profiles", patientProfileId, clinicId);
}

/** A sala pertence à clínica? */
export function roomBelongsToClinic(roomId: string, clinicId: string) {
  return belongsToClinic("clinic_rooms", roomId, clinicId);
}

/** O usuário (ex.: terapeuta escolhido no formulário) é membro ativo da clínica? */
export async function userBelongsToClinic(userId: string, clinicId: string): Promise<boolean> {
  return (await getClinicMembership(clinicId, userId)) !== null;
}

/** clinic_id da agenda recorrente, ou null se não existir. */
export async function getScheduleClinicId(scheduleId: string): Promise<string | null> {
  const { data } = await (supabaseAdmin as any)
    .from("clinic_recurring_schedules")
    .select("clinic_id")
    .eq("id", scheduleId)
    .maybeSingle();
  return (data as { clinic_id: string } | null)?.clinic_id ?? null;
}

/** Escapa texto para interpolar em HTML (nome da criança vem de formulário público). */
export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}
