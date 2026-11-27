// ─── Equipe e contexto da clínica (fatia 1 · R4 parte A) ─────────────────────
// Server-only. Funções puras (userId, input) => Result<T>; as ServerFns em
// src/lib/clinic-members.functions.ts só repassam o userId do middleware.
// Toda query filtra por clinic_id. Nunca logar nome, e-mail ou CPF.
import { z } from "zod";
import {
  AccessError,
  assertClinicRole,
  db,
  fail,
  logClinicEvent,
  ok,
  run,
} from "@/server/clinic/access.server";
import {
  updateMemberInput,
  type ClinicContext,
  type ClinicMemberView,
  type ClinicRole,
  type Result,
  type Specialty,
} from "@/types/fatia1";

// ─── Entradas ────────────────────────────────────────────────────────────────
export const clinicContextInput = z.object({ clinicId: z.string().uuid().optional() });
export type ClinicContextInput = z.infer<typeof clinicContextInput>;

export const listClinicMembersInput = z.object({ clinicId: z.string().uuid() });
export type ListClinicMembersInput = z.infer<typeof listClinicMembersInput>;

export type UpdateMemberInput = z.infer<typeof updateMemberInput>;

// ─── Nomes de pessoas (profiles) ─────────────────────────────────────────────
interface ProfileRow {
  id: string;
  full_name: string | null;
  email: string | null;
}

/** Nome e e-mail por userId, a partir de profiles. Sem nome: parte local do e-mail. */
export type PersonInfo = { name: string; email: string; fullName: string | null };
export async function loadPeople(userIds: string[]): Promise<Map<string, PersonInfo>> {
  const out = new Map<string, PersonInfo>();
  const ids = [...new Set(userIds.filter(Boolean))];
  if (ids.length === 0) return out;
  const { data, error } = await db.from("profiles").select("id, full_name, email").in("id", ids);
  if (error) throw error;
  for (const p of (data ?? []) as ProfileRow[]) {
    const email = p.email ?? "";
    const name = p.full_name?.trim() || (email ? email.split("@")[0] : "") || "Profissional";
    out.set(p.id, { name, email, fullName: p.full_name?.trim() || null });
  }
  return out;
}

// ─── Projeção ────────────────────────────────────────────────────────────────
interface MemberRow {
  user_id: string;
  role: ClinicRole;
  specialty: Specialty | null;
  council_code: string | null;
  council_number: string | null;
  council_state: string | null;
  joined_at: string | null;
  archived_at: string | null;
}
const MEMBER_COLUMNS =
  "user_id, role, specialty, council_code, council_number, council_state, joined_at, archived_at";

function toMemberView(m: MemberRow, people: Map<string, PersonInfo>): ClinicMemberView {
  const person = people.get(m.user_id);
  return {
    userId: m.user_id,
    name: person?.name ?? "Profissional",
    email: person?.email ?? "",
    role: m.role,
    specialty: m.specialty ?? null,
    council: {
      code: m.council_code ?? null,
      number: m.council_number ?? null,
      state: m.council_state ?? null,
    },
    joinedAt: m.joined_at ?? null,
    archived: !!m.archived_at,
  };
}

// ─── getClinicContextServer ──────────────────────────────────────────────────
export function getClinicContext(
  userId: string,
  input: ClinicContextInput,
): Promise<Result<ClinicContext>> {
  return run(async () => {
    const parsed = clinicContextInput.safeParse(input ?? {});
    if (!parsed.success) return fail("dados_invalidos", "Dados inválidos.");
    let q = db
      .from("clinic_members")
      .select("clinic_id, role, joined_at, archived_at")
      .eq("user_id", userId)
      .not("joined_at", "is", null)
      .is("archived_at", null);
    if (parsed.data.clinicId) q = q.eq("clinic_id", parsed.data.clinicId);
    const { data: rows, error } = await q.order("joined_at", { ascending: true }).limit(1);
    if (error) throw error;
    const m = (rows ?? [])[0] as { clinic_id: string; role: ClinicRole } | undefined;
    if (!m) return fail("sem_acesso", "Você não tem acesso a esta clínica.");

    const { data: clinic, error: cErr } = await db
      .from("clinics")
      .select("id, name, family_sees_insurance, require_supervisor_review")
      .eq("id", m.clinic_id)
      .maybeSingle();
    if (cErr) throw cErr;
    if (!clinic) return fail("nao_encontrado", "Clínica não encontrada.");

    return ok<ClinicContext>({
      clinicId: clinic.id,
      clinicName: clinic.name,
      role: m.role,
      userId,
      settings: {
        familySeesInsurance: !!clinic.family_sees_insurance,
        requireSupervisorReview: !!clinic.require_supervisor_review,
      },
    });
  });
}

// ─── listClinicMembersServer ─────────────────────────────────────────────────
export function listClinicMembers(
  userId: string,
  input: ListClinicMembersInput,
): Promise<Result<ClinicMemberView[]>> {
  return run(async () => {
    const parsed = listClinicMembersInput.safeParse(input);
    if (!parsed.success) return fail("dados_invalidos", "Dados inválidos.");
    const { clinicId } = parsed.data;
    await assertClinicRole(clinicId, userId, ["coordinator", "receptionist"]);

    const { data, error } = await db
      .from("clinic_members")
      .select(MEMBER_COLUMNS)
      .eq("clinic_id", clinicId);
    if (error) throw error;
    const rows = (data ?? []) as MemberRow[];
    const people = await loadPeople(rows.map((r) => r.user_id));
    return ok(
      rows
        .map((r) => toMemberView(r, people))
        .sort(
          (a, b) =>
            Number(a.archived) - Number(b.archived) || a.name.localeCompare(b.name, "pt-BR"),
        ),
    );
  });
}

// ─── updateClinicMemberServer ────────────────────────────────────────────────
export function updateClinicMember(
  userId: string,
  input: UpdateMemberInput,
): Promise<Result<ClinicMemberView>> {
  return run(async () => {
    const parsed = updateMemberInput.safeParse(input);
    if (!parsed.success) return fail("dados_invalidos", "Confira os dados do profissional.");
    const d = parsed.data;
    await assertClinicRole(d.clinicId, userId, ["coordinator"]);

    const { data: current, error: curErr } = await db
      .from("clinic_members")
      .select(MEMBER_COLUMNS)
      .eq("clinic_id", d.clinicId)
      .eq("user_id", d.userId)
      .maybeSingle();
    if (curErr) throw curErr;
    if (!current) return fail("nao_encontrado", "Profissional não encontrado nesta clínica.");
    const cur = current as MemberRow;

    const isSelf = d.userId === userId;
    if (isSelf && d.role !== undefined && d.role !== cur.role) {
      throw new AccessError(
        "sem_acesso",
        "Não é possível alterar o próprio papel. Peça a outra pessoa da coordenação.",
      );
    }
    if (isSelf && d.archived === true) {
      throw new AccessError(
        "sem_acesso",
        "Não é possível arquivar o próprio acesso. Peça a outra pessoa da coordenação.",
      );
    }

    const patch: Record<string, unknown> = {};
    if (d.role !== undefined && d.role !== cur.role) patch.role = d.role;
    const setIfChanged = (col: keyof MemberRow, value: string | null) => {
      if ((cur[col] ?? null) !== value) patch[col] = value;
    };
    if (d.specialty !== undefined) setIfChanged("specialty", d.specialty);
    if (d.councilCode !== undefined) setIfChanged("council_code", d.councilCode?.trim() || null);
    if (d.councilNumber !== undefined)
      setIfChanged("council_number", d.councilNumber?.trim() || null);
    if (d.councilState !== undefined)
      setIfChanged("council_state", d.councilState ? d.councilState.toUpperCase() : null);
    if (d.archived !== undefined && d.archived !== !!cur.archived_at) {
      patch.archived_at = d.archived ? new Date().toISOString() : null;
    }

    let row = cur;
    if (Object.keys(patch).length > 0) {
      const { data: updated, error } = await db
        .from("clinic_members")
        .update(patch)
        .eq("clinic_id", d.clinicId)
        .eq("user_id", d.userId)
        .select(MEMBER_COLUMNS)
        .single();
      if (error) throw error;
      row = updated as MemberRow;
      await logClinicEvent(userId, "clinic_member_updated", {
        clinic_id: d.clinicId,
        member_user_id: d.userId,
        role_from: "role" in patch ? cur.role : null,
        role_to: "role" in patch ? (patch.role as string) : null,
        specialty_changed: "specialty" in patch,
        council_changed:
          "council_code" in patch || "council_number" in patch || "council_state" in patch,
        archived: "archived_at" in patch ? !!patch.archived_at : null,
      });
    }

    const people = await loadPeople([row.user_id]);
    return ok(toMemberView(row, people));
  });
}
