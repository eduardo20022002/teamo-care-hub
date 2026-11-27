import { createFileRoute, Outlet, Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ChevronDown, LogOut, Settings, Users } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { getProfile } from "@/services/profile.service";
import { LoadingSpinner } from "@/components/common/LoadingSpinner";
import { signOut } from "@/services/auth.service";
import { toast } from "sonner";
import { useClinicaAtual } from "@/components/clinica/fatia1/useClinicaAtual";
import { ClinicBottomNav } from "@/components/clinica/fatia1/ClinicBottomNav";
import { SemPermissao, ErroDeCarga } from "@/components/clinica/fatia1/SemPermissao";
import {
  itemAtivo,
  menuDoPapel,
  NOME_DO_PAPEL,
  podeAbrir,
} from "@/components/clinica/fatia1/papeis";

const HEADER_GRADIENT = "linear-gradient(to right, #4F46E5, #7C3AED, #EC4899)";

export const Route = createFileRoute("/_auth/clinica")({
  head: () => ({
    meta: [{ title: "Clínica — TEAmo" }],
  }),
  component: ClinicLayout,
});

// Menu por papel (doc 52, T1 e seção 3.3). A matriz vive em
// src/components/clinica/fatia1/papeis.ts. "Grupos" saiu do menu até
// funcionar no servidor (UX52-T1-05); a "Fila de espera" virou aba de Pacientes.
function ClinicLayout() {
  const navigate = useNavigate();
  const routerState = useRouterState();
  const [avatarMenuOpen, setAvatarMenuOpen] = useState(false);
  const { user, userId, carregando, erro, tentarDeNovo, clinica, papel } = useClinicaAtual();

  const profileQuery = useQuery({
    queryKey: ["profile", userId],
    queryFn: () => getProfile(userId),
    enabled: !!userId,
    staleTime: 60_000,
  });

  const currentPath = routerState.location.pathname;
  const esperando = carregando || profileQuery.isLoading;

  // Guard: o acesso vem do vínculo com a clínica (clinic_members.role), não do
  // tipo de conta. Sem vínculo: a coordenação vai criar a clínica; os demais
  // voltam para a área da família.
  useEffect(() => {
    if (esperando || erro) return;
    if (clinica) return;
    if (profileQuery.data?.user_type === "clinic_coordinator") {
      if (currentPath !== "/clinica/onboarding") navigate({ to: "/clinica/onboarding" });
    } else if (profileQuery.data) {
      navigate({ to: "/dashboard" });
    }
  }, [esperando, erro, clinica, profileQuery.data, currentPath, navigate]);

  if (esperando) {
    return <LoadingSpinner label="Carregando clínica..." />;
  }

  if (erro) {
    return (
      <div className="mx-auto max-w-md p-6">
        <ErroDeCarga oque="os dados da clínica" onTentar={tentarDeNovo} />
      </div>
    );
  }

  if (!clinica) return null;

  const itens = menuDoPapel(papel);
  const permitido = podeAbrir(papel, currentPath);

  const displayName = (() => {
    const meta = user?.user_metadata as { display_name?: string } | undefined;
    if (meta?.display_name?.trim()) return meta.display_name.trim();
    // Nunca o começo do e-mail (revisão de Design, item 5).
    return profileQuery.data?.full_name?.trim() || (papel ? NOME_DO_PAPEL[papel] : "Equipe");
  })();

  const initials =
    displayName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((p) => p[0])
      .join("")
      .toUpperCase() || "TE";
  const ehCoordenacao = papel === "coordinator";

  const handleSignOut = async () => {
    await signOut("manual");
    toast.success("Sessão encerrada.");
    navigate({ to: "/login" });
  };

  return (
    <div className="min-h-screen" style={{ background: "#F6F7FB" }}>
      {/* Cabeçalho fixo com o gradiente da clínica (identidade mantida) */}
      <header
        className="fixed top-0 left-0 right-0 z-50 flex items-center gap-4 px-4 md:px-6"
        style={{ height: 56, background: HEADER_GRADIENT }}
      >
        <Link to="/clinica" className="flex min-h-11 shrink-0 items-center gap-2">
          <span className="text-white font-extrabold text-lg tracking-tight">TEAmo</span>
          <span
            className="text-xs font-semibold uppercase tracking-widest px-2 py-0.5 rounded"
            style={{ background: "rgba(255,255,255,0.2)", color: "#FFFFFF" }}
          >
            Clínica
          </span>
        </Link>

        {/* Menu do papel — desktop/tablet (no celular, barra inferior) */}
        <nav aria-label="Menu da clínica" className="hidden md:flex items-center gap-1 mx-4">
          {itens.map((item) => {
            const isActive = itemAtivo(item, currentPath);
            return (
              <Link
                key={item.id}
                to={item.to}
                className={[
                  "flex min-h-11 items-center px-3 rounded-md text-sm font-medium transition-colors",
                  isActive ? "bg-white/20 text-white" : "text-white hover:bg-white/10",
                ].join(" ")}
                aria-current={isActive ? "page" : undefined}
              >
                {item.rotulo}
              </Link>
            );
          })}
        </nav>

        <div className="flex-1" />

        {/* Avatar: nome, clínica e papel */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setAvatarMenuOpen((v) => !v)}
            aria-haspopup="menu"
            aria-expanded={avatarMenuOpen}
            className="flex min-h-11 items-center gap-2 rounded-full pl-1 pr-2 hover:bg-white/20 transition-colors"
          >
            <span className="sr-only">Menu da conta:</span>
            <div
              className="h-8 w-8 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0"
              style={{ background: "rgba(255,255,255,0.25)" }}
              aria-hidden="true"
            >
              {initials}
            </div>
            <span className="text-white text-sm font-medium hidden md:block">{displayName}</span>
            <span className="sr-only md:hidden">{displayName}</span>
            <ChevronDown size={14} color="#FFFFFF" aria-hidden="true" />
          </button>

          {avatarMenuOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={() => setAvatarMenuOpen(false)} />
              <div
                role="menu"
                className="absolute right-0 top-12 z-20 w-60 rounded-xl bg-white py-1 shadow-xl"
                style={{ border: "0.5px solid #E5E7EB" }}
              >
                <div className="px-4 py-3 border-b border-gray-100">
                  <p className="text-sm font-semibold text-gray-900 truncate">{displayName}</p>
                  <p className="text-sm text-gray-700 truncate mt-0.5">{clinica.name}</p>
                  {papel && (
                    <p className="text-sm text-gray-700 mt-0.5">Acesso: {NOME_DO_PAPEL[papel]}</p>
                  )}
                </div>
                {ehCoordenacao && (
                  <>
                    <Link
                      role="menuitem"
                      to="/clinica/equipe"
                      onClick={() => setAvatarMenuOpen(false)}
                      className="flex min-h-11 items-center gap-2.5 px-4 text-sm text-gray-800 hover:bg-gray-50 transition-colors"
                    >
                      <Users size={15} className="text-gray-600" aria-hidden="true" />
                      Equipe
                    </Link>
                    <Link
                      role="menuitem"
                      to="/clinica/configuracoes"
                      onClick={() => setAvatarMenuOpen(false)}
                      className="flex min-h-11 items-center gap-2.5 px-4 text-sm text-gray-800 hover:bg-gray-50 transition-colors"
                    >
                      <Settings size={15} className="text-gray-600" aria-hidden="true" />
                      Configurações
                    </Link>
                  </>
                )}
                <div className="border-t border-gray-100 mt-1 pt-1">
                  <button
                    role="menuitem"
                    type="button"
                    onClick={() => void handleSignOut()}
                    className="flex min-h-11 w-full items-center gap-2.5 px-4 text-sm text-red-700 hover:bg-red-50 transition-colors"
                  >
                    <LogOut size={15} aria-hidden="true" />
                    Sair
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </header>

      {/* Conteúdo: deslocado pelo cabeçalho e, no celular, pela barra inferior */}
      <main className="pt-14 pb-24 md:pb-0">
        {permitido ? <Outlet /> : <SemPermissao papel={papel} />}
      </main>

      <ClinicBottomNav papel={papel} pathname={currentPath} />
    </div>
  );
}
