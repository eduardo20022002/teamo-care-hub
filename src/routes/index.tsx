import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useAuth } from "@/hooks/useAuth";
import { LoadingSpinner } from "@/components/common/LoadingSpinner";

export const Route = createFileRoute("/")({
  component: IndexRedirect,
});

// App instalado (PWA): quem abre pelo ícone já é usuário, então sem sessão vai direto
// para /login, e não para a página pública de captação.
function isInstalledApp(): boolean {
  if (typeof window === "undefined") return false;
  const iosStandalone = (window.navigator as Navigator & { standalone?: boolean }).standalone;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches === true || iosStandalone === true
  );
}

function IndexRedirect() {
  const { user, loading } = useAuth();
  // Enquanto a sessão do Supabase não foi restaurada (inclui o SSR), não redireciona:
  // evita mandar quem está logado para a página pública por um "flash" sem sessão.
  if (loading) return <LoadingSpinner />;
  if (user) return <Navigate to="/dashboard" replace />;
  // Sem sessão: navegador vai para a apresentação pública (/interesse, que tem "Entrar");
  // PWA instalada vai para /login. `replace` evita loop no botão voltar.
  return <Navigate to={isInstalledApp() ? "/login" : "/interesse"} replace />;
}
