import { useMemo, useState, type ReactNode } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Copy } from "lucide-react";
import { toast } from "sonner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useClinicaAtual } from "@/components/clinica/fatia1/useClinicaAtual";
import { pode, type PapelClinica } from "@/components/clinica/fatia1/papeis";
import { ErroDeCarga, NaoEncontrado } from "@/components/clinica/fatia1/SemPermissao";
import {
  DIAS_SEMANA,
  ESPECIALIDADE_ROTULO,
  FORMA_PAGAMENTO_ROTULO,
  STATUS_CANCELADOS,
  STATUS_CLINICA,
  type Especialidade,
  type StatusSessao,
} from "@/components/clinica/fatia1/glossario";
import { hojeISO } from "@/components/clinica/fatia1/hoje";
import { useMembros, useSessoesIntervalo } from "@/components/clinica/fatia1/dadosDaClinica";
import {
  chavesPacientes,
  usePacientesGateway,
} from "@/components/clinica/fatia1/pacientes-gateway";
import type {
  ConviteFamilia,
  MotivoDesfazer,
  PacienteFicha,
} from "@/components/clinica/fatia1/pacientes-contrato";
import {
  MOTIVOS_DESFAZER,
  TEXTOS_CONVITE,
  TEXTOS_FAMILIA,
  TEXTOS_FICHA,
  dataBR,
  diaMes,
  ehDoPaciente,
  idadeTexto,
  normalizarTexto,
  textoConectada,
  textoArquivado,
  textoConviteEnviado,
  textoDesfeita,
  textoWhatsApp,
  tituloArquivar,
  tituloDesfazer,
} from "@/components/clinica/fatia1/pacientes";
import {
  EtiquetaPaciente,
  EtiquetasDoPaciente,
  linhaDeApoio,
} from "@/components/clinica/fatia1/PacienteLinha";
import {
  ConviteFamiliaDialog,
  copiarTexto,
} from "@/components/clinica/fatia1/ConviteFamiliaDialog";
import {
  AvisoInline,
  CLASSE_BOTAO_PRIMARIO,
  CLASSE_BOTAO_SECUNDARIO,
  CLASSE_CARTAO,
  CLASSE_INPUT,
  COR_APOIO_FORA_DO_CARTAO,
  Carregando,
  ESTILO_BOTAO_SECUNDARIO,
  ESTILO_CARTAO,
  ESTILO_INPUT,
  MensagemErro,
  descritoPor,
} from "@/components/clinica/fatia1/pacientes-ui";

export const Route = createFileRoute("/_auth/clinica/pacientes/$pacienteId")({
  head: () => ({
    meta: [{ title: "Ficha do paciente — Clínica TEAmo" }],
  }),
  component: FichaPacientePage,
});

// T4. Ficha do paciente: resumo, sessões e família e acesso.
function FichaPacientePage() {
  const { pacienteId } = Route.useParams();
  const { clinicId, clinica, papel, userId, carregando, erro, tentarDeNovo } = useClinicaAtual();
  const gateway = usePacientesGateway();

  const query = useQuery({
    queryKey: chavesPacientes.ficha(clinicId, pacienteId),
    enabled: !!clinicId,
    staleTime: 30_000,
    queryFn: async () => {
      const r = await gateway.obter({ clinicId, pacienteId });
      if (!r.ok && r.erro !== "nao_encontrado" && r.erro !== "sem_permissao")
        throw new Error(r.erro);
      return r;
    },
  });

  if (erro) {
    return (
      <Pagina>
        <ErroDeCarga oque="os dados da clínica" onTentar={tentarDeNovo} />
      </Pagina>
    );
  }
  if (carregando || query.isLoading) {
    return (
      <Pagina>
        <Skeleton className="h-8 w-56" />
        <Carregando
          rotulo="Carregando a ficha do paciente"
          linhas={3}
          onTentar={() => void query.refetch()}
        />
      </Pagina>
    );
  }
  if (query.isError) {
    return (
      <Pagina>
        <ErroDeCarga oque="a ficha do paciente" onTentar={() => void query.refetch()} />
      </Pagina>
    );
  }
  // Não existe e é de outra clínica: o mesmo texto (doc 52, 2.2).
  if (!query.data || !query.data.ok) return <NaoEncontrado />;

  return (
    <Ficha
      paciente={query.data.paciente}
      clinicId={clinicId}
      nomeClinica={clinica?.name ?? "clínica"}
      papel={papel}
      userId={userId}
      escritaDisponivel={gateway.escritaDisponivel}
    />
  );
}

function Pagina({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex w-full max-w-[1100px] flex-col gap-4 px-4 py-5 md:px-6">
      {children}
    </div>
  );
}

function Ficha({
  paciente,
  clinicId,
  nomeClinica,
  papel,
  userId,
  escritaDisponivel,
}: {
  paciente: PacienteFicha;
  clinicId: string;
  nomeClinica: string;
  papel: PapelClinica | null;
  userId: string;
  escritaDisponivel: boolean;
}) {
  const [aba, setAba] = useState("resumo");
  const hoje = hojeISO();
  const apoio = linhaDeApoio(paciente, hoje);

  return (
    <Pagina>
      <Link
        to="/clinica/pacientes"
        className="inline-flex min-h-11 w-fit items-center gap-2 text-base font-medium text-indigo-700 hover:underline"
      >
        <ArrowLeft size={18} aria-hidden="true" />
        Pacientes
      </Link>
      <header className="flex flex-col gap-2">
        <h1 className="break-words text-2xl font-bold text-gray-900">{paciente.nome}</h1>
        {apoio && (
          <p className="text-base" style={{ color: COR_APOIO_FORA_DO_CARTAO }}>
            {apoio}
          </p>
        )}
        <EtiquetasDoPaciente paciente={paciente} />
      </header>

      <Tabs value={aba} onValueChange={setAba} className="flex min-w-0 flex-col gap-3">
        <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
          <TabsList className="h-auto w-max gap-1 bg-gray-100 p-1">
            {[
              ["resumo", "Resumo"],
              ["sessoes", "Sessões"],
              ["familia", "Família e acesso"],
            ].map(([v, r]) => (
              <TabsTrigger
                key={v}
                value={v}
                className="min-h-11 px-4 text-base text-gray-700 data-[state=active]:text-gray-900"
              >
                {r}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <TabsContent value="resumo" className="mt-0">
          <AbaResumo
            paciente={paciente}
            clinicId={clinicId}
            papel={papel}
            escritaDisponivel={escritaDisponivel}
            hoje={hoje}
          />
        </TabsContent>
        <TabsContent value="sessoes" className="mt-0">
          {aba === "sessoes" && (
            <AbaSessoes
              paciente={paciente}
              clinicId={clinicId}
              papel={papel}
              userId={userId}
              hoje={hoje}
            />
          )}
        </TabsContent>
        <TabsContent value="familia" className="mt-0">
          <AbaFamilia
            paciente={paciente}
            clinicId={clinicId}
            papel={papel}
            nomeClinica={nomeClinica}
          />
        </TabsContent>
      </Tabs>
    </Pagina>
  );
}

// ─── Resumo ─────────────────────────────────────────────────────────────────

function Linha({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
      <dt className="text-sm font-medium text-gray-700 sm:w-56 sm:shrink-0 sm:text-base">
        {rotulo}
      </dt>
      <dd className="min-w-0 break-words text-base text-gray-900">{children}</dd>
    </div>
  );
}

function Cartao({ titulo, children }: { titulo: string; children: ReactNode }) {
  const id = `cartao-${normalizarTexto(titulo).replace(/\W+/g, "-")}`;
  return (
    <section
      aria-labelledby={id}
      className={CLASSE_CARTAO + " flex flex-col gap-3 p-4"}
      style={ESTILO_CARTAO}
    >
      <h2 id={id} className="text-lg font-semibold text-gray-900">
        {titulo}
      </h2>
      {children}
    </section>
  );
}

function AbaResumo({
  paciente,
  clinicId,
  papel,
  escritaDisponivel,
  hoje,
}: {
  paciente: PacienteFicha;
  clinicId: string;
  papel: PapelClinica | null;
  escritaDisponivel: boolean;
  hoje: string;
}) {
  const responsaveis = paciente.responsaveis;
  // Só avisa quando o servidor informa a cobertura (undefined = não sabemos).
  const faltaCarteirinha =
    paciente.cobertura !== undefined &&
    (paciente.formaPagamento === "convenio" || paciente.formaPagamento === "misto") &&
    !paciente.cobertura?.numeroCarteirinha;
  // O convite vai só para responsável legal com e-mail (S4/S5).
  const semEmail =
    !!responsaveis &&
    responsaveis.length > 0 &&
    !responsaveis.some((r) => r.responsavelLegal && r.email);
  const temDetalhes =
    paciente.nascimento !== undefined ||
    paciente.diagnostico !== undefined ||
    paciente.formaPagamento !== undefined ||
    responsaveis !== undefined;
  const mais: [string, string | null | undefined][] = [
    ["Escola", paciente.escola],
    ["Endereço", paciente.endereco],
    ["Contato de emergência", paciente.contatoEmergencia],
    ["Observações de rotina", paciente.observacoesRotina],
  ];

  return (
    <div className="flex flex-col gap-4">
      {faltaCarteirinha && <AvisoInline>{TEXTOS_FICHA.faltaCarteirinha}</AvisoInline>}
      {semEmail && <AvisoInline>{TEXTOS_FICHA.semEmail}</AvisoInline>}

      {temDetalhes && (
        <Cartao titulo="Criança">
          <dl className="flex flex-col gap-3">
            {paciente.nascimento && (
              <Linha rotulo="Data de nascimento">
                {dataBR(paciente.nascimento)}
                {idadeTexto(paciente.nascimento, hoje)
                  ? ` (${idadeTexto(paciente.nascimento, hoje)})`
                  : ""}
              </Linha>
            )}
            {paciente.diagnostico && (
              <Linha rotulo="Diagnóstico ou hipótese">{paciente.diagnostico}</Linha>
            )}
            {paciente.cid && <Linha rotulo="CID">{paciente.cid}</Linha>}
            {paciente.especialidades && paciente.especialidades.length > 0 && (
              <Linha rotulo="Especialidades">
                {paciente.especialidades
                  .map((e: Especialidade) => ESPECIALIDADE_ROTULO[e] ?? e)
                  .join(", ")}
              </Linha>
            )}
            {pode.verCpf(papel) && paciente.cpfMascarado && (
              <Linha rotulo="CPF da criança">{paciente.cpfMascarado}</Linha>
            )}
          </dl>
        </Cartao>
      )}

      {responsaveis && responsaveis.length > 0 && (
        <Cartao titulo="Responsáveis">
          <ul className="flex flex-col gap-3">
            {responsaveis.map((r) => (
              <li
                key={r.id}
                className="flex flex-col gap-1 rounded-lg p-3"
                style={{ border: "1px solid #DEE2E6" }}
              >
                <p className="text-base font-semibold text-gray-900">
                  {r.nome} <span className="font-normal text-gray-700">({r.parentesco})</span>
                </p>
                {r.celular && <p className="text-base text-gray-900">Celular: {r.celular}</p>}
                <p className="text-base text-gray-900">E-mail: {r.email ?? "não cadastrado"}</p>
                {pode.verCpf(papel) && r.cpfMascarado && (
                  <p className="text-base text-gray-900">CPF: {r.cpfMascarado}</p>
                )}
                {(r.responsavelLegal || r.responsavelFinanceiro) && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {r.responsavelLegal && <EtiquetaPaciente texto="Responsável legal" />}
                    {r.responsavelFinanceiro && <EtiquetaPaciente texto="Responsável financeiro" />}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Cartao>
      )}

      {(paciente.formaPagamento || paciente.cobertura) && (
        <Cartao titulo="Forma de pagamento">
          <dl className="flex flex-col gap-3">
            {paciente.formaPagamento && (
              <Linha rotulo="Como a família paga">
                {FORMA_PAGAMENTO_ROTULO[paciente.formaPagamento]}
              </Linha>
            )}
            {paciente.cobertura && (
              <>
                <Linha rotulo="Plano de saúde">{paciente.cobertura.plano}</Linha>
                <Linha rotulo="Número da carteirinha">
                  {paciente.cobertura.numeroCarteirinha ?? "não cadastrado"}
                </Linha>
                {paciente.cobertura.validadeCarteirinha && (
                  <Linha rotulo="Validade da carteirinha">
                    {dataBR(paciente.cobertura.validadeCarteirinha)}
                  </Linha>
                )}
              </>
            )}
          </dl>
        </Cartao>
      )}

      {mais.some(([, v]) => v) && (
        <Cartao titulo="Mais informações">
          <dl className="flex flex-col gap-3">
            {mais.map(([r, v]) =>
              v ? (
                <Linha key={r} rotulo={r}>
                  {v}
                </Linha>
              ) : null,
            )}
          </dl>
        </Cartao>
      )}

      {escritaDisponivel && pode.arquivarPaciente(papel) && !paciente.arquivado && (
        <ArquivarPaciente paciente={paciente} clinicId={clinicId} />
      )}
    </div>
  );
}

function ArquivarPaciente({ paciente, clinicId }: { paciente: PacienteFicha; clinicId: string }) {
  const gateway = usePacientesGateway();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [aberto, setAberto] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  async function arquivar() {
    setAviso(null);
    setEnviando(true);
    try {
      const r = await gateway.arquivar({ clinicId, pacienteId: paciente.id });
      if (r.ok) {
        setAberto(false);
        toast.success(textoArquivado(r.sessoesCanceladas), { duration: 5000 });
        void queryClient.invalidateQueries({ queryKey: chavesPacientes.todas });
        void queryClient.invalidateQueries({ queryKey: ["clinicSessions"] });
        void navigate({ to: "/clinica/pacientes" });
        return;
      }
      setAviso(r.mensagem ?? TEXTOS_FICHA.arquivarErro);
    } catch {
      setAviso(TEXTOS_FICHA.arquivarErro);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="flex">
      <button
        type="button"
        className={CLASSE_BOTAO_SECUNDARIO + " w-full sm:w-fit"}
        style={ESTILO_BOTAO_SECUNDARIO}
        onClick={() => {
          setAviso(null);
          setAberto(true);
        }}
      >
        {TEXTOS_FICHA.arquivar}
      </button>
      <AlertDialog open={aberto} onOpenChange={setAberto}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-lg font-bold text-gray-900">
              {tituloArquivar(paciente.nome)}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-base text-gray-700">
              {TEXTOS_FICHA.arquivarDescricao}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {aviso && <AvisoInline tom="erro">{aviso}</AvisoInline>}
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel className="min-h-11 text-base">
              {TEXTOS_FICHA.voltar}
            </AlertDialogCancel>
            <button
              type="button"
              disabled={enviando}
              aria-busy={enviando || undefined}
              onClick={() => void arquivar()}
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-red-700 px-5 text-base font-semibold text-white hover:bg-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700 focus-visible:ring-offset-2 disabled:opacity-60"
            >
              {TEXTOS_FICHA.arquivarConfirmar}
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ─── Sessões ────────────────────────────────────────────────────────────────

const SEMANAS_A_FRENTE = 8;

function diaDaSemana(iso: string): string {
  const [a, m, d] = iso.split("-").map(Number);
  return DIAS_SEMANA[new Date(Date.UTC(a, m - 1, d)).getUTCDay()];
}

function AbaSessoes({
  paciente,
  clinicId,
  papel,
  userId,
  hoje,
}: {
  paciente: PacienteFicha;
  clinicId: string;
  papel: PapelClinica | null;
  userId: string;
  hoje: string;
}) {
  const veTudo = pode.verAgendaToda(papel);
  const query = useSessoesIntervalo(clinicId, hoje, SEMANAS_A_FRENTE * 7, {
    therapistId: veTudo ? null : userId,
  });
  const membros = useMembros(clinicId);
  const nomes = useMemo(
    () => new Map((membros.data ?? []).map((m) => [m.userId, m.nome])),
    [membros.data],
  );

  const proximas = useMemo(
    () =>
      (query.data ?? [])
        .filter((s) => ehDoPaciente(s, paciente))
        .filter((s) => !STATUS_CANCELADOS.includes(s.status as StatusSessao))
        .sort((a, b) =>
          (a.session_date + a.start_time).localeCompare(b.session_date + b.start_time),
        ),
    [query.data, paciente],
  );

  if (query.isLoading)
    return (
      <Carregando rotulo="Carregando sessões" linhas={3} onTentar={() => void query.refetch()} />
    );
  if (query.isError) return <ErroDeCarga oque="as sessões" onTentar={() => void query.refetch()} />;

  return (
    <Cartao titulo={`Próximas sessões (${SEMANAS_A_FRENTE} semanas)`}>
      {proximas.length === 0 ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-base text-gray-700">
            Nenhuma sessão marcada nas próximas {SEMANAS_A_FRENTE} semanas.
          </p>
          {pode.agendar(papel) && (
            <Link
              to="/clinica/agenda"
              search={{ paciente: paciente.id }}
              className={CLASSE_BOTAO_PRIMARIO}
            >
              Marcar sessões
            </Link>
          )}
        </div>
      ) : (
        <ul className="flex flex-col divide-y divide-gray-200">
          {proximas.map((s) => {
            const esp = s.specialty
              ? (ESPECIALIDADE_ROTULO[s.specialty as Especialidade] ?? s.specialty)
              : null;
            const prof = nomes.get(s.therapist_user_id);
            return (
              <li
                key={s.id}
                className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="text-base font-semibold text-gray-900">
                    {diaDaSemana(s.session_date)}, {diaMes(s.session_date)} às{" "}
                    {s.start_time.slice(0, 5)}
                  </p>
                  <p className="text-sm text-gray-700">{[esp, prof].filter(Boolean).join(" · ")}</p>
                </div>
                <EtiquetaPaciente texto={STATUS_CLINICA[s.status as StatusSessao] ?? s.status} />
              </li>
            );
          })}
        </ul>
      )}
    </Cartao>
  );
}

// ─── Família e acesso ───────────────────────────────────────────────────────

function AbaFamilia({
  paciente,
  clinicId,
  papel,
  nomeClinica,
}: {
  paciente: PacienteFicha;
  clinicId: string;
  papel: PapelClinica | null;
  nomeClinica: string;
}) {
  const gateway = usePacientesGateway();
  const queryClient = useQueryClient();
  const [dialogo, setDialogo] = useState(false);
  // Convite criado nesta tela: o único momento em que o link existe em claro.
  const [conviteLocal, setConviteLocal] = useState<ConviteFamilia | null>(null);
  const [cancelado, setCancelado] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [anuncio, setAnuncio] = useState("");

  const podeConvidar = pode.convidarFamilia(papel);
  const vinculo = paciente.vinculo;
  const conectado = vinculo?.status === "ativo";
  const convite = cancelado ? null : (conviteLocal ?? paciente.conviteAtivo ?? null);

  const recarregar = () => void queryClient.invalidateQueries({ queryKey: chavesPacientes.todas });

  async function cancelarConvite() {
    setAviso(null);
    try {
      const r = await gateway.cancelarConvite({ clinicId, pacienteId: paciente.id });
      if (r.ok) {
        setCancelado(true);
        setConviteLocal(null);
        toast.success(TEXTOS_FAMILIA.conviteCancelado, { duration: 5000 });
        setAnuncio(TEXTOS_FAMILIA.conviteCancelado);
        recarregar();
        return;
      }
      setAviso(r.mensagem ?? TEXTOS_FAMILIA.cancelarErro);
    } catch {
      setAviso(TEXTOS_FAMILIA.cancelarErro);
    }
  }

  async function copiarConvite(c: ConviteFamilia) {
    if (!c.link) {
      setAviso(TEXTOS_FAMILIA.linkSoNaCriacao);
      return;
    }
    const ok = await copiarTexto(textoWhatsApp(nomeClinica, c.link));
    if (ok) {
      toast.success(TEXTOS_CONVITE.linkCopiado, { duration: 5000 });
      setAnuncio(TEXTOS_CONVITE.linkCopiado);
    } else {
      setAviso(TEXTOS_CONVITE.naoCopiou);
    }
  }

  return (
    <Cartao titulo="Família e acesso">
      <p aria-live="polite" className="sr-only">
        {anuncio}
      </p>

      {conectado && vinculo && (
        <div className="flex flex-col gap-3">
          {vinculo.desde && (
            <p className="text-base text-gray-900">
              {textoConectada(vinculo.desde, vinculo.aceitoPor)}
            </p>
          )}
          <div>
            <h3 className="text-base font-semibold text-gray-900">
              {TEXTOS_FAMILIA.oQueAFamiliaVe}
            </h3>
            <ul className="mt-1 list-disc pl-6 text-base text-gray-900">
              {TEXTOS_FAMILIA.itensQueAFamiliaVe.map((i) => (
                <li key={i}>{i}</li>
              ))}
            </ul>
          </div>
          {pode.desfazerConexao(papel) && (
            <DesfazerConexao paciente={paciente} clinicId={clinicId} aoDesfazer={recarregar} />
          )}
        </div>
      )}

      {!conectado && (
        <div className="flex flex-col gap-3">
          {vinculo?.status === "revogado" && vinculo.revogadoEm && (
            <p className="text-base text-gray-900">
              {textoDesfeita(vinculo.revogadoEm, vinculo.revogadoPor, vinculo.revogadoPeloLado)}
            </p>
          )}
          {convite ? (
            <>
              <p className="text-base text-gray-900">
                {textoConviteEnviado(convite.emailMascarado, convite.criadoEm, convite.expiraEm)}
              </p>
              {podeConvidar && (
                <div className="flex flex-col gap-2 sm:flex-row">
                  <button
                    type="button"
                    className={CLASSE_BOTAO_PRIMARIO}
                    onClick={() => void copiarConvite(convite)}
                  >
                    <Copy size={18} aria-hidden="true" />
                    {TEXTOS_FAMILIA.copiarLinkConvite}
                  </button>
                  <button
                    type="button"
                    className={CLASSE_BOTAO_SECUNDARIO}
                    style={ESTILO_BOTAO_SECUNDARIO}
                    onClick={() => void cancelarConvite()}
                  >
                    {TEXTOS_FAMILIA.cancelarConvite}
                  </button>
                </div>
              )}
              {podeConvidar && !convite.link && (
                <button
                  type="button"
                  className={CLASSE_BOTAO_SECUNDARIO + " w-full sm:w-fit"}
                  style={ESTILO_BOTAO_SECUNDARIO}
                  onClick={() => setDialogo(true)}
                >
                  {TEXTOS_CONVITE.criarNovo}
                </button>
              )}
            </>
          ) : (
            <>
              <p className="text-base text-gray-900">{TEXTOS_FAMILIA.semVinculo}</p>
              {podeConvidar && (
                <button
                  type="button"
                  className={CLASSE_BOTAO_PRIMARIO + " w-full sm:w-fit"}
                  onClick={() => setDialogo(true)}
                >
                  {TEXTOS_FAMILIA.convidar}
                </button>
              )}
            </>
          )}
        </div>
      )}

      {aviso && (
        <AvisoInline tom={aviso === TEXTOS_FAMILIA.linkSoNaCriacao ? "atencao" : "erro"}>
          {aviso}
        </AvisoInline>
      )}

      {podeConvidar && (
        <ConviteFamiliaDialog
          aberto={dialogo}
          aoMudar={setDialogo}
          clinicId={clinicId}
          pacienteId={paciente.id}
          nomeCrianca={paciente.nome}
          nomeClinica={nomeClinica}
          responsaveis={paciente.responsaveis}
          conviteAtivo={convite}
          aoCriar={(c) => {
            setCancelado(false);
            setConviteLocal(c);
            setAviso(null);
            recarregar();
          }}
        />
      )}
    </Cartao>
  );
}

function DesfazerConexao({
  paciente,
  clinicId,
  aoDesfazer,
}: {
  paciente: PacienteFicha;
  clinicId: string;
  aoDesfazer: () => void;
}) {
  const gateway = usePacientesGateway();
  const [aberto, setAberto] = useState(false);
  const [motivo, setMotivo] = useState<MotivoDesfazer | "">("");
  const [erroMotivo, setErroMotivo] = useState<string | undefined>();
  const [detalhe, setDetalhe] = useState("");
  const [erroDetalhe, setErroDetalhe] = useState<string | undefined>();
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const idMotivo = "desfazer-motivo";
  const idDetalhe = "desfazer-detalhe";

  async function desfazer() {
    setAviso(null);
    if (!motivo) {
      setErroMotivo(TEXTOS_FAMILIA.motivoErro);
      document.getElementById(idMotivo)?.focus();
      return;
    }
    setErroMotivo(undefined);
    // "Outro" exige o motivo em texto (revokeLinkByClinicServer).
    if (motivo === "outro" && !detalhe.trim()) {
      setErroDetalhe(TEXTOS_FAMILIA.detalheErro);
      document.getElementById(idDetalhe)?.focus();
      return;
    }
    setErroDetalhe(undefined);
    setEnviando(true);
    try {
      const r = await gateway.desfazerConexao({
        clinicId,
        pacienteId: paciente.id,
        motivo,
        detalhe: motivo === "outro" ? detalhe : null,
      });
      if (r.ok) {
        setAberto(false);
        toast.success(TEXTOS_FAMILIA.desfeita, { duration: 5000 });
        aoDesfazer();
        return;
      }
      // Nunca mostrar como desfeita sem ter sido (T12).
      setAviso(r.mensagem ?? TEXTOS_FAMILIA.desfazerErro);
    } catch {
      setAviso(TEXTOS_FAMILIA.desfazerErro);
    } finally {
      setEnviando(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className={CLASSE_BOTAO_SECUNDARIO + " w-full sm:w-fit"}
        style={ESTILO_BOTAO_SECUNDARIO}
        onClick={() => {
          setMotivo("");
          setErroMotivo(undefined);
          setDetalhe("");
          setErroDetalhe(undefined);
          setAviso(null);
          setAberto(true);
        }}
      >
        {TEXTOS_FAMILIA.desfazer}
      </button>
      <AlertDialog open={aberto} onOpenChange={setAberto}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-lg font-bold text-gray-900">
              {tituloDesfazer(paciente.nome)}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-base text-gray-700">
              {TEXTOS_FAMILIA.desfazerTexto}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={idMotivo} className="text-base font-medium text-gray-900">
              {TEXTOS_FAMILIA.motivo}
              <span className="ml-1 text-sm font-normal text-gray-700">(obrigatório)</span>
            </label>
            <select
              id={idMotivo}
              value={motivo}
              aria-required
              aria-invalid={erroMotivo ? true : undefined}
              aria-describedby={descritoPor(idMotivo, false, !!erroMotivo)}
              onChange={(e) => setMotivo(e.target.value as MotivoDesfazer | "")}
              className={CLASSE_INPUT}
              style={ESTILO_INPUT}
            >
              <option value="">Escolha</option>
              {MOTIVOS_DESFAZER.map((m) => (
                <option key={m.valor} value={m.valor}>
                  {m.rotulo}
                </option>
              ))}
            </select>
            <MensagemErro id={idMotivo} erro={erroMotivo} />
          </div>
          {motivo === "outro" && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={idDetalhe} className="text-base font-medium text-gray-900">
                {TEXTOS_FAMILIA.detalhe}
                <span className="ml-1 text-sm font-normal text-gray-700">(obrigatório)</span>
              </label>
              <textarea
                id={idDetalhe}
                rows={2}
                maxLength={300}
                value={detalhe}
                aria-required
                aria-invalid={erroDetalhe ? true : undefined}
                aria-describedby={descritoPor(idDetalhe, false, !!erroDetalhe)}
                onChange={(e) => setDetalhe(e.target.value)}
                className={CLASSE_INPUT + " h-auto min-h-20 py-2"}
                style={ESTILO_INPUT}
              />
              <MensagemErro id={idDetalhe} erro={erroDetalhe} />
            </div>
          )}
          {aviso && <AvisoInline tom="erro">{aviso}</AvisoInline>}
          <AlertDialogFooter className="gap-2">
            <AlertDialogCancel className="min-h-11 text-base">
              {TEXTOS_FICHA.voltar}
            </AlertDialogCancel>
            <button
              type="button"
              disabled={enviando}
              aria-busy={enviando || undefined}
              onClick={() => void desfazer()}
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-red-700 px-5 text-base font-semibold text-white hover:bg-red-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-700 focus-visible:ring-offset-2 disabled:opacity-60"
            >
              {TEXTOS_FAMILIA.desfazer}
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
