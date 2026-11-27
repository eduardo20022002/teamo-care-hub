import { createFileRoute, Outlet } from "@tanstack/react-router";
import { PacientesGatewayProvider } from "@/components/clinica/fatia1/pacientes-gateway";

// Pacientes (doc 52, T2-T5): /clinica/pacientes (lista), /novo (cadastro) e
// /$pacienteId (ficha). Esta rota só guarda o gateway de dados das filhas.
export const Route = createFileRoute("/_auth/clinica/pacientes")({
  component: PacientesLayout,
});

function PacientesLayout() {
  return (
    <PacientesGatewayProvider>
      <Outlet />
    </PacientesGatewayProvider>
  );
}
