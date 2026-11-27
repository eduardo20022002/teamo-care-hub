// ─── Gateway da fatia 1: ServerFns da parte A -> contrato das telas ──────────
// Puro (sem React e sem servidor): recebe as funções já com autenticação e
// traduz Result<T> do contrato A (src/types/fatia1.ts) para os tipos em
// português de pacientes-contrato.ts. Testado em pacientes.test.ts com
// funções falsas; o hook que liga as ServerFns de verdade está em
// pacientes-gateway.ts.

import type {
  CreatedLinkInvite,
  ErrorCode,
  FamilyLinkView,
  GuardianView,
  LinkRevokeReason,
  PatientDetail,
  PatientInput,
  PatientListItem,
  Result,
} from "@/types/fatia1";
import type {
  ConviteFamilia,
  Falha,
  PacienteFicha,
  PacienteResumo,
  PacientesGateway,
  Responsavel,
  VinculoFamilia,
} from "./pacientes-contrato";
import { formatarCelular, mascararEmail } from "./pacientes";

/** As ServerFns de A, já com os headers de autenticação. */
export type FnsFatia1 = {
  listar(d: { clinicId: string; archived: boolean }): Promise<Result<PatientListItem[]>>;
  obter(d: { clinicId: string; patientId: string }): Promise<Result<PatientDetail>>;
  criar(d: PatientInput): Promise<Result<{ patientId: string; duplicateWarning: boolean }>>;
  atualizar(d: PatientInput & { patientId: string }): Promise<Result<PatientDetail>>;
  arquivar(d: {
    clinicId: string;
    patientId: string;
    reason: string;
  }): Promise<Result<{ cancelledFutureSessions: number }>>;
  criarConvite(d: {
    clinicId: string;
    patientId: string;
    guardianId: string;
  }): Promise<Result<CreatedLinkInvite>>;
  cancelarConvite(d: { clinicId: string; patientId: string }): Promise<Result<void>>;
  desfazerConexao(d: {
    clinicId: string;
    patientId: string;
    reason: LinkRevokeReason;
    reasonText?: string | null;
  }): Promise<Result<void>>;
};

/**
 * archivePatientServer exige `reason` (3 a 200 letras), mas não grava o texto
 * (patients.service.ts, archivePatient). A tela T4 não pede motivo.
 */
export const MOTIVO_ARQUIVAR_PADRAO = "Arquivado pela ficha do paciente";

/** Rota pública do convite da família (src/routes/convite-familia.$token.tsx). */
export const ROTA_CONVITE_FAMILIA = "/convite-familia/";

/**
 * Link do convite que a família abre. O servidor devolve a URL com o token no
 * último trecho; montamos sempre `<origem>/convite-familia/<token>` para cair
 * na rota que existe, mesmo que o servidor use outro caminho ou não saiba a
 * própria URL (APP_BASE_URL vazio).
 */
export function linkDoConvite(urlDoServidor: string, origem: string): string {
  const semQuery = urlDoServidor.split(/[?#]/)[0].replace(/\/+$/, "");
  const token = semQuery.slice(semQuery.lastIndexOf("/") + 1);
  return `${origem.replace(/\/+$/, "")}${ROTA_CONVITE_FAMILIA}${token}`;
}

// ─── Erros ────────────────────────────────────────────────────────────────────

const ERRO_POR_CODIGO: Record<ErrorCode, Falha["erro"]> = {
  nao_autenticado: "sem_permissao",
  sem_acesso: "sem_permissao",
  nao_encontrado: "nao_encontrado",
  dados_invalidos: "recusado",
  conflito_horario: "recusado",
  convite_invalido: "recusado",
  convite_outro_email: "recusado",
  nao_e_dono_da_crianca: "recusado",
  crianca_ja_conectada: "recusado",
  vinculo_inativo: "recusado",
  motivo_obrigatorio: "recusado",
  aceite_particular_obrigatorio: "recusado",
  limite_plano: "recusado",
  muitas_tentativas: "recusado",
  erro_interno: "falha",
};

/** Result de erro de A -> Falha da tela. Erro interno fica com o texto da tela. */
export function paraFalha(r: { error: ErrorCode; message: string }): Falha {
  const erro = ERRO_POR_CODIGO[r.error] ?? "falha";
  const mensagem = erro === "falha" ? undefined : r.message?.trim() || undefined;
  return { ok: false, erro, codigo: r.error, ...(mensagem ? { mensagem } : {}) };
}

/** Exceção (rede, validador da ServerFn): nunca mostra o texto cru. */
const FALHA_GENERICA: Falha = { ok: false, erro: "falha" };

async function seguro<T>(fn: () => Promise<T>): Promise<T | Falha> {
  try {
    return await fn();
  } catch {
    return FALHA_GENERICA;
  }
}

// ─── Mapeamento de leitura ────────────────────────────────────────────────────

export function paraResumo(p: PatientListItem): PacienteResumo {
  return {
    id: p.id,
    nome: p.fullName,
    nascimento: p.birthdate,
    especialidades: [...p.specialties],
    formaPagamento: p.payerType ?? null,
    familiaConectada: p.familyLink === "conectada",
    arquivado: p.archived,
    situacao: p.careStatus,
  };
}

export function paraResponsavel(g: GuardianView): Responsavel {
  return {
    id: g.id,
    nome: g.fullName,
    parentesco: g.relationship,
    celular: g.phone ? formatarCelular(g.phone) || g.phone : null,
    email: g.email,
    cpfMascarado: g.cpfMasked,
    responsavelLegal: g.isLegalGuardian,
    responsavelFinanceiro: g.isFinancialGuardian,
  };
}

function paraConvite(link: FamilyLinkView | null): ConviteFamilia | null {
  if (!link || link.state !== "convite_pendente" || !link.inviteExpiresAt) return null;
  return {
    emailMascarado: mascararEmail(link.inviteEmail),
    criadoEm: null,
    expiraEm: link.inviteExpiresAt,
  };
}

function paraVinculo(link: FamilyLinkView | null): VinculoFamilia | null {
  if (!link) return null;
  if (link.state === "conectada") {
    return {
      status: "ativo",
      desde: link.connectedAt,
      aceitoPor: link.connectedByName,
    };
  }
  if (link.state === "desfeita") {
    return {
      status: "revogado",
      desde: link.connectedAt,
      aceitoPor: link.connectedByName,
      revogadoEm: link.revokedAt,
      revogadoPor: null,
      revogadoPeloLado: link.revokedBySide,
      motivo: link.revokeReason,
    };
  }
  return null;
}

function enderecoEmTexto(a: Record<string, string> | null): string | null {
  if (!a) return null;
  const partes = Object.values(a)
    .map((v) => v.trim())
    .filter(Boolean);
  return partes.length ? partes.join(", ") : null;
}

export function paraFicha(p: PatientDetail): PacienteFicha {
  return {
    ...paraResumo(p),
    clinicId: p.clinicId,
    diagnostico: p.diagnosisText,
    cid: p.cid,
    origem: p.source,
    responsaveis: p.guardians.map(paraResponsavel),
    escola: p.school,
    endereco: enderecoEmTexto(p.address),
    conviteAtivo: paraConvite(p.link),
    vinculo: paraVinculo(p.link),
  };
}

// ─── Gateway ──────────────────────────────────────────────────────────────────

export function criarGatewayFatia1(
  fns: FnsFatia1,
  origem: () => string = () => (typeof window === "undefined" ? "" : window.location.origin),
): PacientesGateway {
  return {
    escritaDisponivel: true,

    listar: ({ clinicId, aba }) =>
      seguro(async () => {
        const r = await fns.listar({ clinicId, archived: aba === "arquivados" });
        return r.ok ? { ok: true as const, pacientes: r.data.map(paraResumo) } : paraFalha(r);
      }),

    obter: ({ clinicId, pacienteId }) =>
      seguro(async () => {
        const r = await fns.obter({ clinicId, patientId: pacienteId });
        return r.ok ? { ok: true as const, paciente: paraFicha(r.data) } : paraFalha(r);
      }),

    criar: (input) =>
      seguro(async () => {
        const r = await fns.criar(input);
        return r.ok
          ? { ok: true as const, id: r.data.patientId, duplicadoProvavel: r.data.duplicateWarning }
          : paraFalha(r);
      }),

    atualizar: (input) =>
      seguro(async () => {
        const r = await fns.atualizar(input);
        return r.ok ? { ok: true as const, paciente: paraFicha(r.data) } : paraFalha(r);
      }),

    arquivar: ({ clinicId, pacienteId, motivo }) =>
      seguro(async () => {
        const reason = motivo?.trim() && motivo.trim().length >= 3 ? motivo.trim() : null;
        const r = await fns.arquivar({
          clinicId,
          patientId: pacienteId,
          reason: reason ?? MOTIVO_ARQUIVAR_PADRAO,
        });
        return r.ok
          ? { ok: true as const, sessoesCanceladas: r.data.cancelledFutureSessions }
          : paraFalha(r);
      }),

    criarConvite: ({ clinicId, pacienteId, guardianId }) =>
      seguro(async () => {
        const r = await fns.criarConvite({ clinicId, patientId: pacienteId, guardianId });
        if (!r.ok) return paraFalha(r);
        return {
          ok: true as const,
          link: linkDoConvite(r.data.url, origem()),
          email: r.data.email,
          emailMascarado: mascararEmail(r.data.email),
          expiraEm: r.data.expiresAt,
        };
      }),

    cancelarConvite: ({ clinicId, pacienteId }) =>
      seguro(async () => {
        const r = await fns.cancelarConvite({ clinicId, patientId: pacienteId });
        return r.ok ? { ok: true as const } : paraFalha(r);
      }),

    desfazerConexao: ({ clinicId, pacienteId, motivo, detalhe }) =>
      seguro(async () => {
        const r = await fns.desfazerConexao({
          clinicId,
          patientId: pacienteId,
          reason: motivo,
          reasonText: detalhe?.trim() ? detalhe.trim() : null,
        });
        return r.ok ? { ok: true as const } : paraFalha(r);
      }),
  };
}
