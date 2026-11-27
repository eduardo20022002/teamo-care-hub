// ─── Cobertura da sessão (fronteira com a parte D) ───────────────────────────
// Server-only. Decisão A15: autorização e saldo do convênio são da parte D.
// Este arquivo é só o FALLBACK da parte A: enquanto D não publicar
// src/lib/clinic-insurance.server.ts, a resposta é sempre null e o chamador
// grava coverage_status = 'nao_verificada'.
//
// D SUBSTITUI ESTE ARQUIVO (ou faz ele reexportar a implementação de D),
// mantendo a mesma assinatura. Nada mais na parte A precisa mudar.
import type { CoverageResolution, Specialty } from "@/types/fatia1";

/**
 * Pergunta a D se a sessão tem cobertura do convênio na data.
 * null = "não sei" (sem implementação de D): o agendamento segue como 'nao_verificada'.
 */
export async function resolveCoverageForSession(
  _clinicId: string,
  _patientId: string,
  _specialty: Specialty,
  _date: string,
): Promise<CoverageResolution | null> {
  return null;
}
