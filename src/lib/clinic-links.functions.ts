// ─── ServerFns da clínica: convite e conexão com a família (fatia 1 · A) ─────
// Contrato: src/types/fatia1.ts (FATIA1_SERVER_FNS). Regra de negócio em
// src/server/clinic/links.service.ts; userId sempre do middleware.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  cancelLinkInvite,
  createLinkInvite,
  revokeLinkByClinic,
} from "@/server/clinic/links.service";
import {
  cancelLinkInviteInput,
  createLinkInviteInput,
  revokeLinkByClinicInput,
} from "@/types/fatia1";

export const createLinkInviteServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => createLinkInviteInput.parse(d))
  .handler(async ({ data, context }) =>
    createLinkInvite((context as { userId: string }).userId, data),
  );

export const cancelLinkInviteServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => cancelLinkInviteInput.parse(d))
  .handler(async ({ data, context }) =>
    cancelLinkInvite((context as { userId: string }).userId, data),
  );

export const revokeLinkByClinicServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => revokeLinkByClinicInput.parse(d))
  .handler(async ({ data, context }) =>
    revokeLinkByClinic((context as { userId: string }).userId, data),
  );
