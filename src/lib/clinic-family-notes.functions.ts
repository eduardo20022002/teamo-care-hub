// ─── ServerFns do recado da sessão para a família (F1-11 · fatia 1 · A) ──────
// Regra de negócio em src/server/clinic/family-notes.service.ts.
import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { saveFamilyNote, unpublishFamilyNote } from "@/server/clinic/family-notes.service";
import { familyNoteInput, unpublishFamilyNoteInput } from "@/types/fatia1";

export const saveFamilyNoteServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => familyNoteInput.parse(d))
  .handler(async ({ data, context }) =>
    saveFamilyNote((context as { userId: string }).userId, data),
  );

export const unpublishFamilyNoteServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => unpublishFamilyNoteInput.parse(d))
  .handler(async ({ data, context }) =>
    unpublishFamilyNote((context as { userId: string }).userId, data),
  );
