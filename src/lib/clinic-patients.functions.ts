// ─── ServerFns de pacientes da clínica (fatia 1 · R4 parte A) ────────────────
// Wrappers finos: autenticação no middleware, userId só do contexto, regra de
// negócio, autorização e projeção por papel em src/server/clinic/patients.service.ts.
//
// createPatientServer/updatePatientServer: a validação de regra (CID para
// convênio, responsável legal) é feita no service e volta como
// { ok: false, error: "dados_invalidos" }, sem lançar exceção para a tela.
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import {
  archivePatient,
  archivePatientInput,
  createPatient,
  endCareTeam,
  endCareTeamInput,
  getPatient,
  getPatientInput,
  listPatients,
  listPatientsInput,
  setCareTeam,
  updatePatient,
  type UpdatePatientInput,
} from "@/server/clinic/patients.service";
import {
  careTeamInput,
  type CareTeamMember,
  type PatientDetail,
  type PatientInput,
  type PatientListItem,
  type Result,
} from "@/types/fatia1";

/** Só confere que é um objeto; o service valida com patientInput e devolve Result. */
const objectInput = z.record(z.string(), z.unknown());

// ─── listPatientsServer ──────────────────────────────────────────────────────
export const listPatientsServer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => listPatientsInput.parse(d))
  .handler(async ({ data, context }): Promise<Result<PatientListItem[]>> => {
    const { userId } = context as { userId: string };
    return listPatients(userId, data);
  });

// ─── getPatientServer ────────────────────────────────────────────────────────
export const getPatientServer = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => getPatientInput.parse(d))
  .handler(async ({ data, context }): Promise<Result<PatientDetail>> => {
    const { userId } = context as { userId: string };
    return getPatient(userId, data);
  });

// ─── createPatientServer ─────────────────────────────────────────────────────
export const createPatientServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => objectInput.parse(d) as unknown as PatientInput)
  .handler(
    async ({
      data,
      context,
    }): Promise<Result<{ patientId: string; duplicateWarning: boolean }>> => {
      const { userId } = context as { userId: string };
      return createPatient(userId, data);
    },
  );

// ─── updatePatientServer ─────────────────────────────────────────────────────
export const updatePatientServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => objectInput.parse(d) as unknown as UpdatePatientInput)
  .handler(async ({ data, context }): Promise<Result<PatientDetail>> => {
    const { userId } = context as { userId: string };
    return updatePatient(userId, data);
  });

// ─── archivePatientServer ────────────────────────────────────────────────────
export const archivePatientServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => archivePatientInput.parse(d))
  .handler(async ({ data, context }): Promise<Result<{ cancelledFutureSessions: number }>> => {
    const { userId } = context as { userId: string };
    return archivePatient(userId, data);
  });

// ─── setCareTeamServer ───────────────────────────────────────────────────────
export const setCareTeamServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => careTeamInput.parse(d))
  .handler(async ({ data, context }): Promise<Result<CareTeamMember>> => {
    const { userId } = context as { userId: string };
    return setCareTeam(userId, data);
  });

// ─── endCareTeamServer ───────────────────────────────────────────────────────
export const endCareTeamServer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => endCareTeamInput.parse(d))
  .handler(async ({ data, context }): Promise<Result<void>> => {
    const { userId } = context as { userId: string };
    return endCareTeam(userId, data);
  });
