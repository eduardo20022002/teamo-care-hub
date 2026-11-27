// Ponte entre as telas de Pacientes e o servidor.
//
// Padrão: o "gateway da fatia 1", com as ServerFns da parte A
// (clinic-patients.functions.ts e clinic-links.functions.ts). A tradução dos
// tipos de A para os tipos das telas fica em pacientes-gateway-fatia1.ts.
// Testes e outras partes podem injetar outro gateway pelo
// `PacientesGatewayProvider`.

import { createContext, createElement, useContext, useMemo, type ReactNode } from "react";
import { useServerFn } from "@tanstack/react-start";
import { authHeaders } from "@/lib/auth-headers";
import {
  archivePatientServer,
  createPatientServer,
  getPatientServer,
  listPatientsServer,
  updatePatientServer,
} from "@/lib/clinic-patients.functions";
import {
  cancelLinkInviteServer,
  createLinkInviteServer,
  revokeLinkByClinicServer,
} from "@/lib/clinic-links.functions";
import type { PacientesGateway } from "./pacientes-contrato";
import { criarGatewayFatia1 } from "./pacientes-gateway-fatia1";

export function useGatewayFatia1(): PacientesGateway {
  const listar = useServerFn(listPatientsServer);
  const obter = useServerFn(getPatientServer);
  const criar = useServerFn(createPatientServer);
  const atualizar = useServerFn(updatePatientServer);
  const arquivar = useServerFn(archivePatientServer);
  const criarConvite = useServerFn(createLinkInviteServer);
  const cancelarConvite = useServerFn(cancelLinkInviteServer);
  const desfazerConexao = useServerFn(revokeLinkByClinicServer);

  return useMemo<PacientesGateway>(
    () =>
      criarGatewayFatia1({
        listar: async (data) => listar({ data, headers: await authHeaders() }),
        obter: async (data) => obter({ data, headers: await authHeaders() }),
        criar: async (data) => criar({ data, headers: await authHeaders() }),
        atualizar: async (data) => atualizar({ data, headers: await authHeaders() }),
        arquivar: async (data) => arquivar({ data, headers: await authHeaders() }),
        criarConvite: async (data) => criarConvite({ data, headers: await authHeaders() }),
        cancelarConvite: async (data) => cancelarConvite({ data, headers: await authHeaders() }),
        desfazerConexao: async (data) => desfazerConexao({ data, headers: await authHeaders() }),
      }),
    [listar, obter, criar, atualizar, arquivar, criarConvite, cancelarConvite, desfazerConexao],
  );
}

const PacientesGatewayContext = createContext<PacientesGateway | null>(null);

/** Sem `gateway`, usa o gateway da fatia 1. Testes podem injetar outro. */
export function PacientesGatewayProvider({
  gateway,
  children,
}: {
  gateway?: PacientesGateway;
  children: ReactNode;
}) {
  const padrao = useGatewayFatia1();
  return createElement(PacientesGatewayContext.Provider, { value: gateway ?? padrao }, children);
}

export function usePacientesGateway(): PacientesGateway {
  const doContexto = useContext(PacientesGatewayContext);
  const padrao = useGatewayFatia1();
  return doContexto ?? padrao;
}

/** Chaves de cache das telas de Pacientes. */
export const chavesPacientes = {
  todas: ["fatia1Pacientes"] as const,
  lista: (clinicId: string, aba: string) => ["fatia1Pacientes", "lista", clinicId, aba] as const,
  ficha: (clinicId: string, pacienteId: string) =>
    ["fatia1Pacientes", "ficha", clinicId, pacienteId] as const,
};
