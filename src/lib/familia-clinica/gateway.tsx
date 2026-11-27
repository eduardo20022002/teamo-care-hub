// Ponto único de encaixe entre as telas da família e o backend da fatia 1.
//
// - Sem configuração: gateway "desligado". Nenhum cartão, seção ou item novo
//   aparece (produção não muda).
// - VITE_FAMILIA_CLINICA_MODO=prototipo: gateway em memória com dados QA e o
//   selo "Protótipo - próxima etapa" (A14).
// - VITE_FAMILIA_CLINICA_MODO=servidor (R4-C2): gateway ligado às ServerFns
//   da parte A, que gravam pelas funções de consentimento do S4. Sem a
//   variável, nada disso é chamado (S5: rota do convite inerte).
import { createContext, useContext, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FamiliaClinicaGateway, FamilyClinicSession } from "./contrato";
import { criarGatewayPrototipo, type PrototipoGateway } from "./prototipo";
import { criarGatewayServidorReal } from "./gateway-servidor-fns";
import { modoFamiliaClinica } from "./regras";

const gatewayDesligado: FamiliaClinicaGateway = {
  kind: "desligado",
  async getInvite() {
    return {
      state: "nao_encontrado",
      clinicName: "",
      clinicPhone: null,
      clinicEmail: null,
      invitedEmailMasked: "",
      expiresAt: new Date(0).toISOString(),
      patientPreview: null,
      viewerCanAccept: false,
      ownerFirstName: null,
    };
  },
  async listMyChildrenForInvite() {
    return [];
  },
  async acceptInvite() {
    return { ok: false, code: "INVALID" };
  },
  async listMyClinicLinks() {
    return [];
  },
  async markRevokeNoticeSeen() {},
  async revokeLinkAsFamily() {
    return { ok: false };
  },
  async listMyClinicSessions() {
    return [];
  },
  async confirmSessions() {
    return { ok: false, code: "NETWORK" };
  },
  async undoConfirmation() {
    return { ok: false, code: "NETWORK" };
  },
  async notifyAbsence() {
    return { ok: false, code: "NETWORK" };
  },
};

let prototipoSingleton: PrototipoGateway | null = null;
export function gatewayPrototipo(): PrototipoGateway {
  if (!prototipoSingleton) prototipoSingleton = criarGatewayPrototipo();
  return prototipoSingleton;
}

/** Comparação estrita: qualquer outro valor (ou nenhum) = desligado. */
export function modoAtual() {
  return modoFamiliaClinica(import.meta.env.VITE_FAMILIA_CLINICA_MODO);
}

export function modoPrototipoAtivo(): boolean {
  return modoAtual() === "prototipo";
}

let gatewayServidor: FamiliaClinicaGateway | null = null;
/** Testes podem trocar o gateway do servidor; só vale com o modo "servidor". */
export function registrarGatewayServidor(gw: FamiliaClinicaGateway) {
  gatewayServidor = gw;
}

function gatewayPadrao(): FamiliaClinicaGateway {
  const modo = modoAtual();
  if (modo === "servidor") return (gatewayServidor ??= criarGatewayServidorReal());
  if (modo === "prototipo") return gatewayPrototipo();
  return gatewayDesligado;
}

const Ctx = createContext<FamiliaClinicaGateway | null>(null);

export function FamiliaClinicaProvider({
  gateway,
  children,
}: {
  gateway: FamiliaClinicaGateway;
  children: ReactNode;
}) {
  return <Ctx.Provider value={gateway}>{children}</Ctx.Provider>;
}

export function useFamiliaClinicaGateway(): FamiliaClinicaGateway {
  return useContext(Ctx) ?? gatewayPadrao();
}

// ── Hooks de dados ──────────────────────────────────────────────────────────
export const QK = {
  links: ["familia-clinica", "links"] as const,
  sessoes: ["familia-clinica", "sessoes"] as const,
};

const DIA = 24 * 3_600_000;

export function useVinculosClinica() {
  const gw = useFamiliaClinicaGateway();
  return useQuery({
    queryKey: [...QK.links, gw.kind],
    queryFn: () => gw.listMyClinicLinks(),
    enabled: gw.kind !== "desligado",
    staleTime: 30_000,
  });
}

/** Sessões de vínculos ativos, de 14 dias atrás a 60 dias à frente. */
export function useSessoesClinica() {
  const gw = useFamiliaClinicaGateway();
  return useQuery({
    queryKey: [...QK.sessoes, gw.kind],
    queryFn: () => {
      const agora = Date.now();
      return gw.listMyClinicSessions({
        from: new Date(agora - 14 * DIA).toISOString(),
        to: new Date(agora + 60 * DIA).toISOString(),
      });
    },
    enabled: gw.kind !== "desligado",
    // UX-F3-01: a sessão criada pela recepção aparece em até 60 s.
    refetchInterval: 45_000,
    staleTime: 15_000,
  });
}

export function useAcoesSessao() {
  const gw = useFamiliaClinicaGateway();
  const qc = useQueryClient();
  const invalidar = () => qc.invalidateQueries({ queryKey: QK.sessoes });

  // Nada fica como confirmado sem estar (UX-F3-06): sem atualização otimista.
  const confirmar = useMutation({
    mutationFn: async (ids: string[]) => {
      const r = await gw.confirmSessions({ sessionIds: ids });
      if (!r.ok) throw new Error(r.code);
      return r;
    },
    onSettled: invalidar,
  });
  const desfazerConfirmacao = useMutation({
    mutationFn: async (id: string) => {
      const r = await gw.undoConfirmation(id);
      if (!r.ok) throw new Error(r.code);
      return r;
    },
    onSettled: invalidar,
  });
  const avisarFalta = useMutation({
    mutationFn: async (input: Parameters<FamiliaClinicaGateway["notifyAbsence"]>[0]) => {
      const r = await gw.notifyAbsence(input);
      if (!r.ok) throw new Error(r.code);
      return r;
    },
    onSettled: invalidar,
  });
  return { confirmar, desfazerConfirmacao, avisarFalta };
}

export function useDesfazerVinculoFamilia() {
  const gw = useFamiliaClinicaGateway();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (linkId: string) => {
      const r = await gw.revokeLinkAsFamily(linkId);
      if (!r.ok) throw new Error("REVOKE_FAILED");
      return r;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QK.links });
      void qc.invalidateQueries({ queryKey: QK.sessoes });
    },
  });
}

export type { FamilyClinicSession };
