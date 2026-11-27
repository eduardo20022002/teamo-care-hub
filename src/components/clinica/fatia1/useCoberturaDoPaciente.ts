// Forma de pagamento e autorização ativa da criança, para o alerta de cobertura
// do Novo agendamento (DX-05). Resolução PROVISÓRIA: a parte D troca este hook
// pela leitura própria (forma de pagamento do cadastro e saldo por especialidade).
//
// Hoje: só a coordenação lê autorizações (listInsuranceAuthorizationsServer).
// Achou autorização ativa -> trata como "Plano de saúde". Para os outros papéis,
// ou sem autorização, a forma de pagamento fica desconhecida e o alerta não aparece.

import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { authHeaders } from "@/lib/auth-headers";
import { listInsuranceAuthorizationsServer } from "@/lib/clinic-financial.functions";
import type { AutorizacaoResumo } from "./agendamento";
import type { FormaPagamento } from "./glossario";
import type { PapelClinica } from "./papeis";
import { escolherAutorizacao, type AutorizacaoBruta } from "./novoAgendamentoRegras";

export type CoberturaDoPaciente = {
  formaPagamento: FormaPagamento | null;
  autorizacao: AutorizacaoResumo | null;
  carregando: boolean;
};

export function useCoberturaDoPaciente(
  clinicId: string,
  papel: PapelClinica | null,
  patientId: string,
  hoje: string,
): CoberturaDoPaciente {
  const list = useServerFn(listInsuranceAuthorizationsServer);
  // Recepção também consulta (doc 65 item 5); se o servidor ainda recusar, a
  // cobertura fica "não verificada" e o aviso não aparece (nunca bloqueia).
  const habilitado = !!clinicId && (papel === "coordinator" || papel === "receptionist");
  const q = useQuery({
    queryKey: ["autorizacoesNovoAgendamento", clinicId],
    enabled: habilitado,
    retry: false,
    staleTime: 60_000,
    queryFn: async (): Promise<AutorizacaoBruta[]> => {
      const res = await list({ data: { clinicId }, headers: await authHeaders() });
      if (!res.ok) throw new Error(res.error);
      return res.authorizations as unknown as AutorizacaoBruta[];
    },
  });
  if (!habilitado || !patientId || !q.data) {
    return { formaPagamento: null, autorizacao: null, carregando: habilitado && q.isLoading };
  }
  const autorizacao = escolherAutorizacao(q.data, patientId, hoje);
  return { formaPagamento: autorizacao ? "convenio" : null, autorizacao, carregando: false };
}
