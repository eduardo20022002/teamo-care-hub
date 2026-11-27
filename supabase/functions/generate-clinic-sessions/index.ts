// Edge Function · generate-clinic-sessions
//
// Gera instâncias em clinic_sessions a partir de um clinic_recurring_schedule.
// Idempotente: usa INSERT ... ON CONFLICT DO NOTHING (UNIQUE constraint).
//
// Autenticação (#116): exige chamada interna (Bearer = service role key ou
// x-internal-token = INTERNAL_FUNCTIONS_TOKEN). A chave pública (anon) é recusada.
//
// Body (POST):
//   { schedule_id: string, weeks_ahead: number }
//
// Deploy:
//   supabase functions deploy generate-clinic-sessions --project-ref oguqnqdqqqzvfrdztykz

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { createGenerateSessionsHandler } from "./handler.ts";

Deno.serve(createGenerateSessionsHandler({
  createClient: (url, key) => createClient(url, key),
  env: (name) => Deno.env.get(name),
}));
