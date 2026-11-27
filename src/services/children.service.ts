import { supabase } from "@/integrations/supabase/client";
import type { Child } from "@/types/database";
import type { ChildInput as ChildFormInput } from "@/lib/validation";
import { createChildWithConsentServer } from "@/lib/consent.functions";
import { authHeaders } from "@/lib/auth-headers";

const DEV_BYPASS =
  import.meta.env.DEV && import.meta.env.VITE_DEV_BYPASS_AUTH === "true";

const MOCK_CHILDREN: Child[] = DEV_BYPASS
  ? [
      {
        id: "mock-child-1",
        user_id: "00000000-0000-0000-0000-000000000001",
        name: "Lucas",
        birth_date: "2026-05-03",
        created_at: new Date().toISOString(),
      } as Child,
    ]
  : [];

export async function listChildren(): Promise<Child[]> {
  if (DEV_BYPASS) return MOCK_CHILDREN;
  const { data, error } = await supabase
    .from("children")
    .select("*")
    .order("created_at", { ascending: true });
  if (error) throw new Error(error.message);
  return data ?? [];
}

/**
 * Cadastra a criança pelo servidor, junto com o consentimento do responsável
 * (LGPD art. 11 I e 14 §1). O cliente não insere mais direto em `children`.
 */
export async function createChild(
  _userId: string,
  input: ChildFormInput,
): Promise<Child> {
  if (!input.consent) {
    throw new Error("Leia e aceite o termo de consentimento para cadastrar a criança.");
  }
  const child = await createChildWithConsentServer({
    data: {
      child: {
        name: input.name.trim(),
        birth_date: input.birth_date,
        diagnoses: input.diagnoses ?? [],
        relation: input.relation ?? undefined,
      },
      consent: input.consent,
    },
    headers: await authHeaders(),
  });
  return child as Child;
}

export async function deleteChild(id: string): Promise<void> {
  const { error } = await supabase.from("children").delete().eq("id", id);
  if (error) throw new Error(error.message);
}
