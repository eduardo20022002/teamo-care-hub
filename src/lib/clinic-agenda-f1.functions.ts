// ─── ServerFns da agenda · fatia 1 (R4 · parte A) ────────────────────────────
// Nomes, métodos e entradas conforme FATIA1_SERVER_FNS (src/types/fatia1.ts).
// Os handlers só repassam o userId do middleware; regra e autorização ficam em
// src/server/clinic/agenda.service.ts. O arquivo antigo
// (clinic-agenda.functions.ts) segue intacto para as telas atuais.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  attendanceInput,
  cancelSessionInput,
  listSessionsInput,
  replacementInput,
  rescheduleInput,
  scheduleInput,
} from "@/types/fatia1";
import {
  cancelSession,
  createReplacement,
  getSessionHistory,
  listSessions,
  markAttendance,
  rescheduleSession,
  scheduleSessions,
} from "@/server/clinic/agenda.service";

const sessionHistoryInput = z.object({ clinicId: z.string().uuid(), sessionId: z.string().uuid() });

export const listSessionsServer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => listSessionsInput.parse(d))
  .handler(async ({ data, context }) => {
    const { userId } = context as { userId: string };
    return listSessions(userId, data);
  });

export const scheduleSessionsServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => scheduleInput.parse(d))
  .handler(async ({ data, context }) => {
    const { userId } = context as { userId: string };
    return scheduleSessions(userId, data);
  });

export const rescheduleSessionServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => rescheduleInput.parse(d))
  .handler(async ({ data, context }) => {
    const { userId } = context as { userId: string };
    return rescheduleSession(userId, data);
  });

export const cancelSessionServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => cancelSessionInput.parse(d))
  .handler(async ({ data, context }) => {
    const { userId } = context as { userId: string };
    return cancelSession(userId, data);
  });

export const markAttendanceServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => attendanceInput.parse(d))
  .handler(async ({ data, context }) => {
    const { userId } = context as { userId: string };
    return markAttendance(userId, data);
  });

export const createReplacementServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => replacementInput.parse(d))
  .handler(async ({ data, context }) => {
    const { userId } = context as { userId: string };
    return createReplacement(userId, data);
  });

export const getSessionHistoryServer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => sessionHistoryInput.parse(d))
  .handler(async ({ data, context }) => {
    const { userId } = context as { userId: string };
    return getSessionHistory(userId, data);
  });
