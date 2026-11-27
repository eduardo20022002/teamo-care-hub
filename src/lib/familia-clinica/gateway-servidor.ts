// Gateway real das telas da família: chama as ServerFns de
// src/lib/familia-clinica-gateway.functions.ts (parte A + S4).
// Ligado por VITE_FAMILIA_CLINICA_MODO=servidor (só no staging, por enquanto).
import { authHeaders } from "@/lib/auth-headers";
import {
  fcAcceptInviteServer,
  fcConfirmSessionsServer,
  fcGetInviteServer,
  fcListChildrenForInviteServer,
  fcListLinksServer,
  fcListSessionsServer,
  fcMarkRevokeNoticeSeenServer,
  fcNotifyAbsenceServer,
  fcRevokeLinkServer,
  fcUndoConfirmationServer,
} from "@/lib/familia-clinica-gateway.functions";
import type { FamiliaClinicaGateway, WriteResult } from "./contrato";

async function headers(): Promise<Record<string, string>> {
  try {
    return await authHeaders();
  } catch {
    return {}; // preview do convite funciona sem login
  }
}

async function safeWrite(fn: () => Promise<WriteResult>): Promise<WriteResult> {
  try {
    return await fn();
  } catch {
    return { ok: false, code: "NETWORK" };
  }
}

export function criarGatewayServidor(): FamiliaClinicaGateway {
  return {
    kind: "servidor",
    async getInvite(token) {
      const r = await fcGetInviteServer({ data: { token }, headers: await headers() });
      return r;
    },
    async listMyChildrenForInvite(token) {
      return fcListChildrenForInviteServer({ data: { token }, headers: await headers() });
    },
    async acceptInvite(input) {
      try {
        return await fcAcceptInviteServer({ data: input, headers: await headers() });
      } catch {
        return { ok: false, code: "NETWORK" };
      }
    },
    async listMyClinicLinks() {
      return fcListLinksServer({ headers: await headers() });
    },
    async markRevokeNoticeSeen(linkId) {
      await fcMarkRevokeNoticeSeenServer({ data: { linkId }, headers: await headers() });
    },
    async revokeLinkAsFamily(linkId) {
      try {
        return await fcRevokeLinkServer({ data: { linkId }, headers: await headers() });
      } catch {
        return { ok: false };
      }
    },
    async listMyClinicSessions(range) {
      return fcListSessionsServer({ data: range, headers: await headers() });
    },
    confirmSessions: (input) =>
      safeWrite(async () => fcConfirmSessionsServer({ data: input, headers: await headers() })),
    undoConfirmation: (sessionId) =>
      safeWrite(async () => fcUndoConfirmationServer({ data: { sessionId }, headers: await headers() })),
    notifyAbsence: (input) =>
      safeWrite(async () => fcNotifyAbsenceServer({ data: input, headers: await headers() })),
  };
}
