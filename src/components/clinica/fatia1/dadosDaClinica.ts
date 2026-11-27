// Leituras compartilhadas pelas telas da clínica (Hoje, Agenda, Novo agendamento).
// Só usa ServerFns que já existem; nenhuma regra de acesso mora aqui.

import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { authHeaders } from "@/lib/auth-headers";
import { addDaysISO } from "@/lib/date";
import { listClinicMembersServer } from "@/lib/clinic.functions";
import { listClinicRoomsServer, listClinicSessionsServer } from "@/lib/clinic-agenda.functions";
import type { ClinicSession } from "@/types/clinic-agenda";
import type { SessaoExistente, Sala } from "./agendamento";

export type Membro = { userId: string; nome: string; papel: string; especialidade: string | null };

type MembroBruto = {
  user_id: string;
  role: string;
  specialty?: string | null;
  joined_at?: string | null;
  profile?: { full_name: string | null; email: string } | null;
  profiles?: { full_name: string | null; email: string } | null;
};

export function nomeDoMembro(m: MembroBruto): string {
  const p = m.profile ?? m.profiles;
  const nome = p?.full_name?.trim();
  if (nome) return nome;
  // Sem nome no perfil: usa a parte antes do @, nunca o ID.
  return p?.email?.split("@")[0] ?? "Profissional sem nome";
}

export function useMembros(clinicId: string) {
  const list = useServerFn(listClinicMembersServer);
  return useQuery({
    queryKey: ["clinicMembersFatia1", clinicId],
    enabled: !!clinicId,
    staleTime: 60_000,
    queryFn: async (): Promise<Membro[]> => {
      const rows = (await list({
        data: { clinicId },
        headers: await authHeaders(),
      })) as unknown as MembroBruto[];
      return rows
        .filter((m) => m.joined_at !== null)
        .map((m) => ({
          userId: m.user_id,
          nome: nomeDoMembro(m),
          papel: m.role,
          especialidade: m.specialty ?? null,
        }));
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
      if (!res.ok) throw new Error(res.error);
      return res.rooms.map((r) => ({ id: r.id, name: r.name, active: r.active }));
    },
  });
}

/** Colunas novas da parte A (opcionais até a migração chegar ao Dev). */
export type SessaoClinica = ClinicSession & {
  patient_id?: string | null;
  location?: "clinica" | "domicilio" | "escola" | "online";
  specialty?: string | null;
  coverage_status?: string;
  family_confirmation?: "pendente" | "confirmada" | "nao_vai";
};

/**
 * Sessões de um intervalo, buscadas de 7 em 7 dias (a ServerFn devolve uma
 * semana por chamada a partir de weekStart).
 */
export function useSessoesIntervalo(
  clinicId: string,
  inicio: string,
  dias: number,
  opts: { therapistId?: string | null; habilitado?: boolean } = {},
) {
  const list = useServerFn(listClinicSessionsServer);
  return useQuery({
    queryKey: ["clinicSessions", clinicId, "intervalo", inicio, dias, opts.therapistId ?? null],
    enabled: !!clinicId && !!inicio && opts.habilitado !== false,
    staleTime: 30_000,
    queryFn: async (): Promise<SessaoClinica[]> => {
      const headers = await authHeaders();
      const blocos = Math.max(1, Math.ceil(dias / 7));
      const respostas = await Promise.all(
        Array.from({ length: blocos }, (_, i) =>
          list({
            data: {
              clinicId,
              weekStart: addDaysISO(inicio, 7 * i),
              therapistId: opts.therapistId ?? null,
            },
            headers,
          }),
        ),
      );
      const fim = addDaysISO(inicio, dias - 1);
      const todas: SessaoClinica[] = [];
      for (const r of respostas) {
        if (!r.ok) throw new Error(r.error);
        todas.push(...(r.sessions as SessaoClinica[]));
      }
      return todas.filter((s) => s.session_date >= inicio && s.session_date <= fim);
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
  };
}
