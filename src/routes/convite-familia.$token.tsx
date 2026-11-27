// T6: rota pública do convite da clínica para a família.
// Sem conta/sessão: pede para entrar (ou criar conta) com o e-mail do convite
// e guarda o token para voltar direto ao consentimento depois (UX52-T6-03).
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { LoadingSpinner } from "@/components/common/LoadingSpinner";
import { ConviteFamiliaFluxo } from "@/components/familia-clinica/ConviteFamiliaFluxo";
import { modoAtual, useFamiliaClinicaGateway } from "@/lib/familia-clinica/gateway";
import { T } from "@/lib/familia-clinica/textos";
import {
  conviteFamiliaAtivo,
  guardarConvitePendente,
  PENDING_FAMILY_INVITE_KEY,
} from "@/lib/familia-clinica/regras";
import { ConviteFamiliaCasca, COR } from "@/components/familia-clinica/ui";
import { signOut } from "@/services/auth.service";

export const Route = createFileRoute("/convite-familia/$token")({
  head: () => ({
    meta: [{ title: "Convite da clínica - TEAmo" }, { name: "robots", content: "noindex" }],
  }),
  component: ConviteFamiliaPage,
});

function ConviteFamiliaPage() {
  const { token } = Route.useParams();
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const gateway = useFamiliaClinicaGateway();
  // S5: com a funcionalidade desligada (A14) ou token malformado, a rota é inerte.
  const ativo = gateway.kind !== "desligado" && conviteFamiliaAtivo(modoAtual(), token);
  // Prévia sem login: só nome da clínica e e-mail mascarado (o token é o segredo).
  const previa = useQuery({
    queryKey: ["familia-clinica", "convite-previa", gateway.kind, token],
    queryFn: () => gateway.getInvite(token),
    enabled: ativo && !loading && !user,
  });
  const emailMasc = previa.data?.invitedEmailMasked || "o e-mail do convite";

  useEffect(() => {
    if (loading) return;
    if (!ativo) return;
    try {
      if (!user) guardarConvitePendente(sessionStorage, modoAtual(), token);
      else if (sessionStorage.getItem(PENDING_FAMILY_INVITE_KEY) === token)
        sessionStorage.removeItem(PENDING_FAMILY_INVITE_KEY);
    } catch {
      /* armazenamento indisponível: a pessoa abre o link de novo */
    }
  }, [ativo, loading, user, token]);

  if (!ativo) {
    return (
      <ConviteFamiliaCasca>
        <p className="mx-auto max-w-md px-4 py-8 text-[17px]" style={{ color: COR.texto }}>
          Não encontramos esta página.
        </p>
      </ConviteFamiliaCasca>
    );
  }

  if (loading) return <LoadingSpinner label="Carregando..." />;

  if (!user) {
    return (
      <ConviteFamiliaCasca>
        <div className="mx-auto flex max-w-md flex-col gap-4 px-4 py-8">
          <h1 className="text-[22px] font-extrabold" style={{ color: COR.texto }}>
            {T.semContaTitulo}
          </h1>
          {previa.data?.clinicName ? (
            <p className="text-[17px] font-semibold" style={{ color: COR.texto }}>
              {T.conviteTitulo(previa.data.clinicName)}
            </p>
          ) : null}
          <p className="text-[17px]" style={{ color: COR.texto }}>
            {T.semContaTexto(emailMasc)}
          </p>
          <Link
            to="/login"
            className="flex min-h-[48px] items-center justify-center rounded-xl bg-[#4F46E5] px-4 text-[16px] font-semibold text-white"
          >
            {T.entrar}
          </Link>
          <Link
            to="/cadastro"
            className="flex min-h-[48px] items-center justify-center rounded-xl border border-[#4F46E5] bg-white px-4 text-[16px] font-semibold text-[#4F46E5]"
          >
            {T.criarConta(emailMasc)}
          </Link>
        </div>
      </ConviteFamiliaCasca>
    );
  }

  return (
    <ConviteFamiliaCasca>
      <ConviteFamiliaFluxo
        token={token}
        gateway={gateway}
        onVerAgenda={() => navigate({ to: "/agenda", hash: "sessoes-da-clinica" })}
        onEntrarComOutroEmail={async () => {
          try {
            guardarConvitePendente(sessionStorage, modoAtual(), token);
          } catch {
            /* ok */
          }
          await signOut();
          navigate({ to: "/login" });
        }}
        onIrParaInicio={() => navigate({ to: "/dashboard" })}
      />
    </ConviteFamiliaCasca>
  );
}
