// R4-C2: liga o gateway da família às ServerFns reais (parte A + S4).
// Só é usado com VITE_FAMILIA_CLINICA_MODO=servidor (ver gateway.tsx).
import { authHeaders } from "@/lib/auth-headers";
import {
  ackRevokedNoticeServer,
  acceptLinkInviteServer,
  confirmFamilySessionsServer,
  getFamilyLinkInviteServer,
  listFamilyClinicLinksServer,
  listFamilyClinicSessionsServer,
  revokeLinkByFamilyServer,
} from "@/lib/family-clinic.functions";
import { criarGatewayServidor, type ChamadasServidor } from "./gateway-servidor";

export function chamadasReais(): ChamadasServidor {
  return {
    verConvite: async (token) =>
      getFamilyLinkInviteServer({ data: { token }, headers: await authHeaders() }),
    aceitar: async (input) => acceptLinkInviteServer({ data: input, headers: await authHeaders() }),
    listarVinculos: async () => listFamilyClinicLinksServer({ headers: await authHeaders() }),
    desfazerVinculo: async (linkId) =>
      revokeLinkByFamilyServer({ data: { linkId }, headers: await authHeaders() }),
    marcarAvisoVisto: async (linkId) =>
      ackRevokedNoticeServer({ data: { linkId }, headers: await authHeaders() }),
    listarSessoes: async (input) =>
      listFamilyClinicSessionsServer({ data: input, headers: await authHeaders() }),
    responder: async (input) =>
      confirmFamilySessionsServer({ data: input, headers: await authHeaders() }),
  };
}

export function criarGatewayServidorReal() {
  return criarGatewayServidor(chamadasReais());
}
