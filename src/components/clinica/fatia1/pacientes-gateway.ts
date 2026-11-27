// Ponte entre as telas de Pacientes e o servidor.
//
// "Gateway atual": usa só ServerFns que já existem. Hoje isso é
// `listClinicPatientsServer` (id e nome dos pacientes vindos da fila). Todo o
// resto devolve { ok: false, erro: "indisponivel" } e a tela mostra o aviso
// AVISO_INDISPONIVEL; nunca finge sucesso.
// Quando a parte A publicar `clinic-patients.functions.ts` e
// `clinic-family-link.functions.ts`, crie aqui o "gateway da fatia 1" com
// essas ServerFns e troque o padrão de `usePacientesGateway` (ver
// pacientes-contrato.ts).

import { createContext, createElement, useContext, useMemo, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { authHeaders } from "@/lib/auth-headers";
import { listClinicPatientsServer } from "@/lib/clinic-financial.functions";
import type { PacientesGateway } from "./pacientes-contrato";

const indisponivel = async () => ({ ok: false as const, erro: "indisponivel" as const });

export function useGatewayAtual(): PacientesGateway {
  const listarPacientes = useServerFn(listClinicPatientsServer);
  return useMemo<PacientesGateway>(() => {
    async function buscar(clinicId: string) {
      const res = await listarPacientes({ data: { clinicId }, headers: await authHeaders() });
      if (!res.ok) return null;
      return res.patients;
    }
    return {
      escritaDisponivel: false,
      async listar({ clinicId, aba }) {
        // O servidor atual não sabe quem está arquivado.
        if (aba === "arquivados") return { ok: false, erro: "indisponivel" };
        const pacientes = await buscar(clinicId);
        if (!pacientes) return { ok: false, erro: "falha" };
        return { ok: true, pacientes: pacientes.map((p) => ({ id: p.id, nome: p.name })) };
      },
      async obter({ clinicId, pacienteId }) {
        const pacientes = await buscar(clinicId);
        if (!pacientes) return { ok: false, erro: "falha" };
        const p = pacientes.find((x) => x.id === pacienteId);
        // Mesmo resultado para "não existe" e "é de outra clínica" (doc 52, 2.2).
        if (!p) return { ok: false, erro: "nao_encontrado" };
        return { ok: true, paciente: { id: p.id, nome: p.name } };
      },
      criar: indisponivel,
      arquivar: indisponivel,
      criarConvite: indisponivel,
      cancelarConvite: indisponivel,
      desfazerConexao: indisponivel,
    };
  }, [listarPacientes]);
}

const PacientesGatewayContext = createContext<PacientesGateway | null>(null);

/** Sem `gateway`, usa o gateway atual. Testes e a parte A podem injetar outro. */
export function PacientesGatewayProvider({
  gateway,
  children,
}: {
  gateway?: PacientesGateway;
  children: ReactNode;
}) {
  const atual = useGatewayAtual();
  return createElement(PacientesGatewayContext.Provider, { value: gateway ?? atual }, children);
}

export function usePacientesGateway(): PacientesGateway {
  const doContexto = useContext(PacientesGatewayContext);
  const atual = useGatewayAtual();
  return doContexto ?? atual;
}

/** Chaves de cache das telas de Pacientes. */
export const chavesPacientes = {
  todas: ["fatia1Pacientes"] as const,
  lista: (clinicId: string, aba: string) => ["fatia1Pacientes", "lista", clinicId, aba] as const,
  ficha: (clinicId: string, pacienteId: string) =>
    ["fatia1Pacientes", "ficha", clinicId, pacienteId] as const,
};
