// Lógica da Edge Function agenda-scheduler, sem import remoto (testável em Node).
import { isInternalCall, unauthorized } from "../_shared/internal-auth.ts";

// deno-lint-ignore no-explicit-any
type SupabaseLike = { rpc: (fn: string) => any };

export interface AgendaSchedulerDeps {
  createClient: (url: string, key: string) => SupabaseLike;
  env: (name: string) => string | undefined;
}

export function createAgendaSchedulerHandler(deps: AgendaSchedulerDeps) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== "POST" && req.method !== "GET") {
      return new Response("Method not allowed", { status: 405 });
    }
    // #117: o agendamento normal é o pg_cron chamando a função SQL direto; esta
    // ponte externa só aceita chamada interna (nunca a chave pública).
    const internal = await isInternalCall(req, {
      serviceRoleKey: deps.env("SUPABASE_SERVICE_ROLE_KEY"),
      internalToken: deps.env("INTERNAL_FUNCTIONS_TOKEN"),
    });
    if (!internal) return unauthorized();

    const supabase = deps.createClient(deps.env("SUPABASE_URL")!, deps.env("SUPABASE_SERVICE_ROLE_KEY")!);
    const { error } = await supabase.rpc("schedule_agenda_notifications");
    if (error) {
      return new Response(
        JSON.stringify({ ok: false, error: error.message }),
        { status: 500, headers: { "Content-Type": "application/json" } },
      );
    }
    return new Response(
      JSON.stringify({ ok: true, ranAt: new Date().toISOString() }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  };
}
