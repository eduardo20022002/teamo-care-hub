// Protótipo navegável do lado da família da fatia 1 (A14: "próxima etapa").
// Só existe com VITE_FAMILIA_CLINICA_MODO=prototipo. Dados fictícios "QA",
// em memória no navegador, sem rede. Serve para a demo e para os testes
// Playwright + axe das telas T6, T10, T11 e T12 sem precisar de login.
import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ConviteFamiliaFluxo } from "@/components/familia-clinica/ConviteFamiliaFluxo";
import { ClinicCard } from "@/components/dashboard/ClinicCard";
import { ClinicSessionsSection } from "@/components/agenda/ClinicSessionsSection";
import { ClinicasQueAcompanham } from "@/components/familia-clinica/ClinicasQueAcompanham";
import { DesfazerConexaoClinicaDialog } from "@/components/familia-clinica/DesfazerConexaoClinicaDialog";
import { Botao, COR, ConviteFamiliaCasca, PrototipoSelo } from "@/components/familia-clinica/ui";
import {
  FamiliaClinicaProvider,
  gatewayPrototipo,
  modoAtual,
} from "@/lib/familia-clinica/gateway";
import { CENARIOS, type CenarioConvite } from "@/lib/familia-clinica/prototipo";

export const Route = createFileRoute("/prototipo/familia-clinica")({
  head: () => ({
    meta: [
      { title: "Protótipo: família e clínica - TEAmo" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: PrototipoPage,
});

type Tela = "convite" | "inicio" | "agenda" | "quem" | "clinica";
const TELAS: Array<[Tela, string]> = [
  ["convite", "Convite (T6)"],
  ["inicio", "Início (T10)"],
  ["agenda", "Agenda (T11)"],
  ["quem", "Quem acompanha (T12)"],
  ["clinica", "Clínica desfaz (T12)"],
];

const ROTULO_CENARIO: Record<CenarioConvite, string> = {
  valido: "Convite válido",
  vencido: "Vencido (E1)",
  outro_email: "Outro e-mail (E2)",
  usado: "Já usado (E3)",
  cancelado: "Cancelado (E7)",
  cuidador: "Cuidadora abre (só a dona aceita)",
  ja_conectada: "Criança já conectada (E6)",
  falha_rede: "Falha de rede ao aceitar (E5)",
};

function PrototipoPage() {
  // Doc 66 N-04: o staging roda em modo "servidor" e a demo mostra o protótipo
  // (doc 71). O protótipo é isolado (dados em memória), então abre nos dois
  // modos; com a variável desligada (produção) continua "não encontrada".
  if (modoAtual() === "desligado") {
    return (
      <ConviteFamiliaCasca>
        <p className="mx-auto max-w-md px-4 py-8 text-[17px]" style={{ color: COR.texto }}>
          Não encontramos esta página. Ela pode ter sido removida ou você não tem acesso.
        </p>
      </ConviteFamiliaCasca>
    );
  }
  return <Prototipo />;
}

function Prototipo() {
  const gw = gatewayPrototipo();
  const qc = useQueryClient();
  const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
  const [tela, setTela] = useState<Tela>((params?.get("tela") as Tela) || "convite");
  const [cenario, setCenario] = useState<CenarioConvite>(
    (params?.get("cenario") as CenarioConvite) || "valido",
  );
  const [falhar, setFalhar] = useState(false);
  const [soDaClinica, setSoDaClinica] = useState(false);
  const [clinicaAberto, setClinicaAberto] = useState(false);
  const [chave, setChave] = useState(0);

  gw.setCenario(cenario);
  gw.setFalharEscrita(falhar);

  const recarregar = () => {
    void qc.invalidateQueries({ queryKey: ["familia-clinica"] });
    setChave((k) => k + 1);
  };

  return (
    <FamiliaClinicaProvider gateway={gw}>
      <ConviteFamiliaCasca>
        <div className="mx-auto max-w-md px-4 pt-4">
          <details className="rounded-2xl border bg-white p-3" style={{ borderColor: COR.borda }}>
            <summary
              className="min-h-[44px] cursor-pointer py-2 text-[16px] font-semibold"
              style={{ color: COR.texto }}
            >
              Controles do protótipo
            </summary>
            <div className="mt-2 flex flex-col gap-3">
              <label
                className="flex flex-col gap-1 text-[15px] font-semibold"
                style={{ color: COR.texto }}
              >
                Tela
                <select
                  value={tela}
                  onChange={(e) => setTela(e.target.value as Tela)}
                  className="min-h-[44px] rounded-xl border px-3 text-[16px]"
                  style={{ borderColor: "#8A9199" }}
                >
                  {TELAS.map(([v, r]) => (
                    <option key={v} value={v}>
                      {r}
                    </option>
                  ))}
                </select>
              </label>
              <label
                className="flex flex-col gap-1 text-[15px] font-semibold"
                style={{ color: COR.texto }}
              >
                Situação do convite
                <select
                  value={cenario}
                  onChange={(e) => {
                    setCenario(e.target.value as CenarioConvite);
                    setChave((k) => k + 1);
                  }}
                  className="min-h-[44px] rounded-xl border px-3 text-[16px]"
                  style={{ borderColor: "#8A9199" }}
                >
                  {CENARIOS.map((c) => (
                    <option key={c} value={c}>
                      {ROTULO_CENARIO[c]}
                    </option>
                  ))}
                </select>
              </label>
              <label
                className="flex min-h-[44px] items-center gap-3 text-[15px] font-semibold"
                style={{ color: COR.texto }}
              >
                <input
                  type="checkbox"
                  checked={falhar}
                  onChange={(e) => setFalhar(e.target.checked)}
                  className="h-6 w-6 accent-[#4F46E5]"
                />
                Simular falha de rede ao salvar
              </label>
              <Botao
                variante="secundario"
                onClick={() => {
                  gw.simularClinicaDesfez();
                  recarregar();
                }}
              >
                Simular: a clínica desfez a conexão
              </Botao>
              <Botao
                variante="secundario"
                onClick={() => {
                  gw.reset({ conectado: true });
                  setFalhar(false);
                  setCenario("valido");
                  recarregar();
                }}
              >
                Recomeçar
              </Botao>
            </div>
          </details>
        </div>

        <div key={`${tela}-${chave}`} className="mx-auto max-w-md px-4 pb-10">
          {tela === "convite" && (
            <div className="-mx-4">
              <ConviteFamiliaFluxo
                token="qa-prototipo"
                gateway={gw}
                onVerAgenda={() => setTela("agenda")}
                onEntrarComOutroEmail={() => undefined}
                onIrParaInicio={() => setTela("inicio")}
              />
            </div>
          )}
          {tela === "inicio" && <ClinicCard />}
          {tela === "agenda" && (
            <ClinicSessionsSection soDaClinica={soDaClinica} onSoDaClinicaChange={setSoDaClinica} />
          )}
          {tela === "quem" && (
            <div className="pt-4">
              <ClinicasQueAcompanham />
            </div>
          )}
          {tela === "clinica" && (
            <div className="flex flex-col gap-3 pt-4">
              <PrototipoSelo />
              <p className="text-[16px]" style={{ color: COR.texto }}>
                Lado da clínica (Coordenação), na ficha da Criança QA 1. A parte B encaixa este
                diálogo na ficha (T4).
              </p>
              <Botao variante="secundario" onClick={() => setClinicaAberto(true)}>
                Desfazer conexão
              </Botao>
              <DesfazerConexaoClinicaDialog
                open={clinicaAberto}
                onOpenChange={setClinicaAberto}
                childName="Criança QA 1"
                onDesfazer={async () => {
                  if (falhar) return false;
                  gw.simularClinicaDesfez();
                  recarregar();
                  return true;
                }}
              />
            </div>
          )}
        </div>
      </ConviteFamiliaCasca>
    </FamiliaClinicaProvider>
  );
}
