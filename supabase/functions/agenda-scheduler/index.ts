// Edge Function · agenda-scheduler
//
// Invoca public.schedule_agenda_notifications() para materializar as
// notificações da Agenda nas próximas 36h.
//
// Autenticação (#117): exige chamada interna (Bearer = service role key ou
// x-internal-token = INTERNAL_FUNCTIONS_TOKEN). A chave pública (anon) é recusada.
//
// Deploy:
//   supabase functions deploy agenda-scheduler --project-ref oguqnqdqqqzvfrdztykz
//
// Trigger externo (opcional, caso pg_cron não esteja habilitado):
//   curl -X POST \
//     -H "Authorization: Bearer SERVICE_ROLE_KEY" \
//     https://oguqnqdqqqzvfrdztykz.supabase.co/functions/v1/agenda-scheduler
//
// Vercel Cron (vercel.json):
//   { "crons": [{ "path": "/api/agenda-scheduler", "schedule": "*/5 * * * *" }] }

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { createAgendaSchedulerHandler } from "./handler.ts";

Deno.serve(createAgendaSchedulerHandler({
  createClient: (url, key) => createClient(url, key),
  env: (name) => Deno.env.get(name),
}));
