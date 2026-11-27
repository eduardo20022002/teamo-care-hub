// ─── ServerFns de contexto e equipe da clínica (fatia 1 · R4 parte A) ────────
// Wrappers finos: autenticação no middleware, userId só do contexto, regra de
// negócio e autorização em src/server/clinic/members.service.ts.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  clinicContextInput,
  getClinicContext,
  listClinicMembers,
  listClinicMembersInput,
  updateClinicMember,
} from "@/server/clinic/members.service";
import {
  updateMemberInput,
  type ClinicContext,
  type ClinicMemberView,
  type Result,
} from "@/types/fatia1";

// ─── getClinicContextServer ──────────────────────────────────────────────────
export const getClinicContextServer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => clinicContextInput.parse(d ?? {}))
  .handler(async ({ data, context }): Promise<Result<ClinicContext>> => {
    const { userId } = context as { userId: string };
    return getClinicContext(userId, data);
  });

// ─── listClinicMembersServer ─────────────────────────────────────────────────
export const listClinicMembersServer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => listClinicMembersInput.parse(d))
  .handler(async ({ data, context }): Promise<Result<ClinicMemberView[]>> => {
    const { userId } = context as { userId: string };
    return listClinicMembers(userId, data);
  });

// ─── updateClinicMemberServer ────────────────────────────────────────────────
export const updateClinicMemberServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => updateMemberInput.parse(d))
  .handler(async ({ data, context }): Promise<Result<ClinicMemberView>> => {
    const { userId } = context as { userId: string };
    return updateClinicMember(userId, data);
  });
