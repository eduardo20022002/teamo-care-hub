// Isolamento entre terapeutas (#99). Server-only.
//
// No módulo de terapeutas, o paciente é uma linha de `children` cujo user_id é
// o terapeuta dono (mesma regra de assertTherapistOwnsChild em
// therapist.functions.ts). Toda ServerFn que recebe childId do cliente e lê com
// service_role precisa confirmar essa posse antes de devolver qualquer campo.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export async function therapistOwnsChild(therapistId: string, childId: string): Promise<boolean> {
  const { data } = await (supabaseAdmin as any)
    .from("children")
    .select("id")
    .eq("id", childId)
    .eq("user_id", therapistId)
    .maybeSingle();
  return !!data;
}
