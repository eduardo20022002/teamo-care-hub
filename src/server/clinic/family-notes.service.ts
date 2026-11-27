// ─── Recado da sessão para a família (F1-11, sem IA) ─────────────────────────
// Server-only. Escreve: quem atendeu a sessão (therapist_user_id) ou a
// coordenação, só em sessão 'realizada'. Recado publicado não é editado: a
// coordenação despublica (auditado) e então pode ser reescrito.
import { assertClinicRole, db, fail, logClinicEvent, ok, run } from "@/server/clinic/access.server";
import { displayNames } from "@/server/clinic/family.service";
import {
  CAN,
  familyNoteInput,
  unpublishFamilyNoteInput,
  type FamilyNoteView,
  type Result,
} from "@/types/fatia1";
import type { z } from "zod";

interface NoteRow {
  id: string;
  session_id: string;
  author_user_id: string;
  body: string;
  status: FamilyNoteView["status"];
  published_at: string | null;
}

const NOTE_COLUMNS = "id, session_id, author_user_id, body, status, published_at";

async function toView(n: NoteRow): Promise<FamilyNoteView> {
  const names = await displayNames([n.author_user_id]);
  return {
    sessionId: n.session_id,
    body: n.body,
    status: n.status,
    authorName: names.get(n.author_user_id) ?? "Equipe da clínica",
    publishedAt: n.published_at,
  };
}

export function saveFamilyNote(
  userId: string,
  input: z.infer<typeof familyNoteInput>,
): Promise<Result<FamilyNoteView>> {
  return run(async () => {
    const role = await assertClinicRole(input.clinicId, userId, CAN.writeFamilyNote);
    const { data: s } = await db
      .from("clinic_sessions")
      .select("id, clinic_id, therapist_user_id, status, patient_id")
      .eq("id", input.sessionId)
      .eq("clinic_id", input.clinicId)
      .maybeSingle();
    if (!s) return fail("nao_encontrado", "Sessão não encontrada.");
    if (role !== "coordinator" && s.therapist_user_id !== userId) {
      return fail(
        "sem_acesso",
        "Só quem atendeu a sessão ou a coordenação pode escrever o recado.",
      );
    }
    if (s.status !== "realizada")
      return fail(
        "dados_invalidos",
        "O recado só pode ser escrito depois que a sessão for marcada como realizada.",
      );

    const { data: existing } = await db
      .from("clinic_session_family_notes")
      .select(NOTE_COLUMNS)
      .eq("session_id", input.sessionId)
      .eq("clinic_id", input.clinicId)
      .maybeSingle();
    if (existing?.status === "publicado") {
      return fail(
        "sem_acesso",
        "Este recado já foi publicado. Para mudar, a coordenação precisa despublicar antes.",
      );
    }

    const nowIso = new Date().toISOString();
    const patch = {
      author_user_id: userId,
      body: input.body,
      status: input.publish ? "publicado" : "rascunho",
      published_at: input.publish ? nowIso : null,
    };
    let saved: NoteRow;
    if (existing) {
      const { data, error } = await db
        .from("clinic_session_family_notes")
        .update(patch)
        .eq("id", existing.id)
        .neq("status", "publicado") // corrida: outra pessoa publicou no meio
        .select(NOTE_COLUMNS)
        .maybeSingle();
      if (error) throw error;
      if (!data)
        return fail(
          "sem_acesso",
          "Este recado já foi publicado. Para mudar, a coordenação precisa despublicar antes.",
        );
      saved = data as NoteRow;
    } else {
      const { data, error } = await db
        .from("clinic_session_family_notes")
        .insert({ clinic_id: input.clinicId, session_id: input.sessionId, ...patch })
        .select(NOTE_COLUMNS)
        .single();
      if (error) {
        if (error.code === "23505")
          return fail(
            "erro_interno",
            "Outra pessoa acabou de salvar um recado nesta sessão. Atualize a tela.",
          );
        throw error;
      }
      saved = data as NoteRow;
    }

    if (input.publish) {
      await logClinicEvent(userId, "clinic_family_note_published", {
        clinic_id: input.clinicId,
        session_id: input.sessionId,
        patient_id: (s.patient_id as string | null) ?? null,
        note_id: saved.id,
      });
    }
    return ok(await toView(saved));
  });
}

export function unpublishFamilyNote(
  userId: string,
  input: z.infer<typeof unpublishFamilyNoteInput>,
): Promise<Result<FamilyNoteView>> {
  return run(async () => {
    await assertClinicRole(input.clinicId, userId, CAN.unpublishFamilyNote);
    const { data: n } = await db
      .from("clinic_session_family_notes")
      .select(NOTE_COLUMNS)
      .eq("session_id", input.sessionId)
      .eq("clinic_id", input.clinicId)
      .maybeSingle();
    if (!n) return fail("nao_encontrado", "Recado não encontrado.");
    if (n.status !== "publicado")
      return fail("dados_invalidos", "Só recado publicado pode ser despublicado.");

    const { data, error } = await db
      .from("clinic_session_family_notes")
      .update({
        status: "despublicado",
        unpublished_by: userId,
        unpublished_at: new Date().toISOString(),
        unpublish_reason: input.reason,
      })
      .eq("id", n.id)
      .eq("status", "publicado")
      .select(NOTE_COLUMNS)
      .maybeSingle();
    if (error) throw error;
    if (!data) return fail("dados_invalidos", "Só recado publicado pode ser despublicado.");

    await logClinicEvent(userId, "clinic_family_note_unpublished", {
      clinic_id: input.clinicId,
      session_id: input.sessionId,
      note_id: n.id as string,
    });
    return ok(await toView(data as NoteRow));
  });
}
