// Clínica e papel de quem está logado. Mesma queryKey ["myClinic"] usada pelas
// outras telas da clínica, para aproveitar o cache.

import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useAuth } from "@/hooks/useAuth";
import { authHeaders } from "@/lib/auth-headers";
import { getMyClinicServer } from "@/lib/clinic.functions";
import { normalizarPapel, type PapelClinica } from "./papeis";

export function useClinicaAtual() {
  const { user, loading } = useAuth();
  const getClinic = useServerFn(getMyClinicServer);
  const query = useQuery({
    queryKey: ["myClinic"],
    queryFn: async () => getClinic({ headers: await authHeaders() }),
    enabled: !!user,
    staleTime: 30_000,
  });
  const papel: PapelClinica | null = normalizarPapel(query.data?.role ?? null);
  return {
    userId: user?.id ?? "",
    user,
    carregando: loading || (!!user && query.isLoading),
    erro: query.isError,
    tentarDeNovo: () => void query.refetch(),
    clinica: query.data?.clinic ?? null,
    clinicId: query.data?.clinic?.id ?? "",
    papel,
  };
}
