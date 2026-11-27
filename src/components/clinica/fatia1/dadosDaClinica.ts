// Leituras compartilhadas pelas telas da clínica (Hoje, Agenda, Novo agendamento,
// ficha do paciente). Usa as ServerFns da parte A (contrato src/types/fatia1.ts);
// nenhuma regra de acesso mora aqui: o servidor decide e filtra por papel.

import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { authHeaders } from "@/lib/auth-headers";
import { addDaysISO } from "@/lib/date";
import { listSessionsServer } from "@/lib/clinic-agenda-f1.functions";
import { listClinicMembersServer } from "@/lib/clinic-members.functions";
// A parte A não tem ServerFn de salas: segue a existente.
import { listClinicRoomsServer } from "@/lib/clinic-agenda.functions";
import type {
  AbsenceReason,
  ClinicMemberView,
  ClinicSessionView,
  CoverageStatus,
  FamilyConfirmation,
} from "@/types/fatia1";
import type { SessaoExistente, Sala } from "./agendamento";
import type { LocalSessao, StatusSessao, TipoSessao } from "./glossario";

export type Membro = { userId: string; nome: string; papel: string; especialidade: string | null };

/** Membros ativos (aceitaram o convite e não estão arquivados), com nome legível. */
export function membrosAtivos(rows: ClinicMemberView[]): Membro[] {
  return rows
    .filter((m) => m.joinedAt !== null && !m.archived)
    .map((m) => ({
      userId: m.userId,
      nome: m.name?.trim() || "Profissional sem nome",
      papel: m.role,
      especialidade: m.specialty ?? null,
    }));
}

/**
 * Equipe da clínica. O servidor só libera para coordenação e recepção; para os
 * outros papéis, passe habilitado=false e use therapist_name das sessões.
 */
export function useMembros(clinicId: string, opts: { habilitado?: boolean } = {}) {
  const list = useServerFn(listClinicMembersServer);
  return useQuery({
    queryKey: ["clinicMembersFatia1", clinicId],
    enabled: !!clinicId && opts.habilitado !== false,
    staleTime: 60_000,
    retry: false,
    queryFn: async (): Promise<Membro[]> => {
      const res = await list({ data: { clinicId }, headers: await authHeaders() });
      if (!res.ok) throw new Error(res.message);
      return membrosAtivos(res.data);
    },
  });
}

export function useSalas(clinicId: string) {
  const list = useServerFn(listClinicRoomsServer);
  return useQuery({
    queryKey: ["clinicRoomsFatia1", clinicId],
    enabled: !!clinicId,
    staleTime: 60_000,
    queryFn: async (): Promise<Sala[]> => {
      const res = await list({ data: { clinicId }, headers: await authHeaders() });
      if (!res.ok) throw new Error("Não conseguimos carregar as salas.");
      return res.rooms.map((r) => ({ id: r.id, name: r.name, active: r.active }));
    },
  });
}

/**
 * Sessão como as telas da fatia 1 usam (nomes em snake_case, como as regras
 * puras de agendamento.ts, agendaVisao.ts e hoje.ts). Vem de ClinicSessionView.
 */
export type SessaoClinica = {
  id: string;
  clinic_id: string;
  session_date: string;
  start_time: string; // HH:MM
  duration_minutes: number;
  therapist_user_id: string;
  /** Nome do profissional vindo do servidor ("" se não houver nome no perfil). */
  therapist_name: string;
  room_id: string | null;
  /** Nome da sala vindo do servidor; nunca o ID. */
  room_name: string | null;
  patient_id: string | null;
  patient_name: string;
  status: StatusSessao;
  session_type: TipoSessao;
  location: LocalSessao;
  specialty: string | null;
  coverage_status: CoverageStatus;
  coverage_note: string | null;
  insurance_authorization_id: string | null;
  family_confirmation: FamilyConfirmation;
  absence_reason: AbsenceReason | null;
  attendance_overdue: boolean;
  replacement_of_session_id: string | null;
};

/** Duração padrão do servidor quando a linha antiga não tem duração. */
export const DURACAO_PADRAO = 60;

export function paraSessaoClinica(v: ClinicSessionView): SessaoClinica {
  return {
    id: v.id,
    clinic_id: v.clinicId,
    session_date: v.date,
    start_time: v.startTime.slice(0, 5),
    duration_minutes: v.durationMinutes ?? DURACAO_PADRAO,
    therapist_user_id: v.therapistUserId,
    therapist_name: v.therapistName ?? "",
    room_id: v.roomId,
    room_name: v.roomName,
    patient_id: v.patientId,
    patient_name: v.patientName,
    status: v.status,
    session_type: v.sessionType,
    location: v.location,
    specialty: v.specialty,
    coverage_status: v.coverageStatus,
    coverage_note: v.coverageNote,
    insurance_authorization_id: v.insuranceAuthorizationId,
    family_confirmation: v.familyConfirmation,
    absence_reason: v.absenceReason,
    attendance_overdue: v.attendanceOverdue,
    replacement_of_session_id: v.replacementOfSessionId,
  };
}

/**
 * Sessões de um intervalo [inicio, inicio + dias - 1] (listSessionsServer, parte A).
 * Equipe clínica: o servidor já devolve só o que a pessoa pode ver.
 */
export function useSessoesIntervalo(
  clinicId: string,
  inicio: string,
  dias: number,
  opts: { therapistId?: string | null; habilitado?: boolean; patientId?: string | null } = {},
) {
  const list = useServerFn(listSessionsServer);
  const fim = addDaysISO(inicio || "2000-01-01", Math.max(1, dias) - 1);
  return useQuery({
    queryKey: [
      "clinicSessions",
      clinicId,
      "intervalo",
      inicio,
      dias,
      opts.therapistId ?? null,
      opts.patientId ?? null,
    ],
    enabled: !!clinicId && !!inicio && opts.habilitado !== false,
    staleTime: 30_000,
    queryFn: async (): Promise<SessaoClinica[]> => {
      const res = await list({
        data: {
          clinicId,
          from: inicio,
          to: fim,
          ...(opts.therapistId ? { therapistUserId: opts.therapistId } : {}),
          ...(opts.patientId ? { patientId: opts.patientId } : {}),
        },
        headers: await authHeaders(),
      });
      if (!res.ok) throw new Error(res.message);
      return res.data.map(paraSessaoClinica);
    },
  });
}

export function paraSessaoExistente(s: SessaoClinica): SessaoExistente {
  return {
    id: s.id,
    session_date: s.session_date,
    start_time: s.start_time,
    duration_minutes: s.duration_minutes,
    therapist_user_id: s.therapist_user_id,
    room_id: s.room_id ?? null,
    patient_id: s.patient_id ?? null,
    patient_name: s.patient_name,
    status: s.status,
    especialidade: s.specialty ?? null,
  };
}

/** Nome do profissional: equipe carregada, senão o nome que veio na sessão. */
export function nomeDoProfissional(
  s: Pick<SessaoClinica, "therapist_user_id" | "therapist_name">,
  membros: Map<string, string>,
): string | null {
  return membros.get(s.therapist_user_id) || s.therapist_name.trim() || null;
}

/** Nome da sala: o que veio na sessão, senão a lista de salas. Nunca o ID. */
export function nomeDaSalaDaSessao(
  s: Pick<SessaoClinica, "room_id" | "room_name">,
  salas: Map<string, string>,
): string | null {
  if (s.room_name?.trim()) return s.room_name.trim();
  return s.room_id ? (salas.get(s.room_id) ?? null) : null;
}
