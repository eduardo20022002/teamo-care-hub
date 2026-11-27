// Vinculação de convite ao e-mail convidado (M7: #34). Server-only.
// Mesma regra já usada em acceptParentProfessionalInviteServer: quem aceita um
// convite precisa estar logado com a conta do e-mail que recebeu o convite.
import { supabaseAdmin } from "@/integrations/supabase/client.server";

export function emailsMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = a?.trim().toLowerCase();
  const y = b?.trim().toLowerCase();
  return !!x && !!y && x === y;
}

/** E-mail da conta logada: claim do JWT, com fallback para o Auth Admin. */
export async function resolveAccountEmail(
  userId: string,
  claims: { email?: unknown } | null | undefined,
): Promise<string | null> {
  if (typeof claims?.email === "string" && claims.email) return claims.email;
  const { data } = await supabaseAdmin.auth.admin.getUserById(userId);
  return data?.user?.email ?? null;
}
