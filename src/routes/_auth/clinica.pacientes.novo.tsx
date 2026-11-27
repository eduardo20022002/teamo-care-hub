import { useEffect, useRef, useState, type ReactNode } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, ChevronDown, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useClinicaAtual } from "@/components/clinica/fatia1/useClinicaAtual";
import { pode } from "@/components/clinica/fatia1/papeis";
import { ErroDeCarga, SemPermissao } from "@/components/clinica/fatia1/SemPermissao";
import {
  ESPECIALIDADES,
  ESPECIALIDADE_ROTULO,
  FORMA_PAGAMENTO_ROTULO,
  type FormaPagamento,
} from "@/components/clinica/fatia1/glossario";
import { hojeISO } from "@/components/clinica/fatia1/hoje";
import {
  chavesPacientes,
  usePacientesGateway,
} from "@/components/clinica/fatia1/pacientes-gateway";
import type {
  PacienteResumo,
  ResultadoLista,
} from "@/components/clinica/fatia1/pacientes-contrato";
import {
  AVISO_INDISPONIVEL,
  MAX_RESPONSAVEIS,
  TEXTOS_CADASTRO,
  acharDuplicado,
  formatarCelular,
  formularioVazio,
  idDoCampo,
  idadeTexto,
  paraNovoPaciente,
  pedeCpf,
  pedeDadosDoPlano,
  responsavelVazio,
  textoDuplicado,
  validarFormPaciente,
  type FormPaciente,
  type FormResponsavel,
} from "@/components/clinica/fatia1/pacientes";
import {
  AvisoInline,
  CLASSE_BOTAO_PRIMARIO,
  CLASSE_BOTAO_SECUNDARIO,
  CLASSE_CARTAO,
  CLASSE_INPUT,
  COR_APOIO_FORA_DO_CARTAO,
  Campo,
  ESTILO_BOTAO_SECUNDARIO,
  ESTILO_CARTAO,
  ESTILO_INPUT,
  MensagemErro,
  descritoPor,
} from "@/components/clinica/fatia1/pacientes-ui";

export const Route = createFileRoute("/_auth/clinica/pacientes/novo")({
  head: () => ({
    meta: [{ title: "Novo paciente — Clínica TEAmo" }],
  }),
  component: NovoPacientePage,
});

// T3. Cadastro de paciente da clínica, sem passar pela fila.
function NovoPacientePage() {
  const { clinicId, papel, carregando, erro, tentarDeNovo } = useClinicaAtual();
  if (carregando) {
    return (
      <div aria-busy="true" className="mx-auto flex w-full max-w-[760px] flex-col gap-3 px-4 py-5">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }
  if (erro) {
    return (
      <div className="mx-auto w-full max-w-[760px] px-4 py-5">
        <ErroDeCarga oque="os dados da clínica" onTentar={tentarDeNovo} />
      </div>
    );
  }
  if (!pode.editarPaciente(papel)) return <SemPermissao papel={papel} />;
  return <FormularioNovoPaciente clinicId={clinicId} />;
}

type Duplicado = { id: string; nome: string; nascimento: string };

function FormularioNovoPaciente({ clinicId }: { clinicId: string }) {
  const gateway = usePacientesGateway();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const hoje = hojeISO();

  const [form, setForm] = useState<FormPaciente>(formularioVazio);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [duplicado, setDuplicado] = useState<Duplicado | null>(null);
  const [salvoId, setSalvoId] = useState<string | null>(null);
  const [maisAberto, setMaisAberto] = useState(false);
  const avisoRef = useRef<HTMLDivElement>(null);
  const duplicadoRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (aviso) avisoRef.current?.focus();
  }, [aviso]);
  useEffect(() => {
    if (duplicado) duplicadoRef.current?.focus();
  }, [duplicado]);

  const mudar = <K extends keyof FormPaciente>(campo: K, valor: FormPaciente[K]) => {
    setForm((f) => ({ ...f, [campo]: valor }));
    setDuplicado(null);
  };
  const mudarResp = (i: number, parcial: Partial<FormResponsavel>) =>
    setForm((f) => ({
      ...f,
      responsaveis: f.responsaveis.map((r, j) => (j === i ? { ...r, ...parcial } : r)),
    }));

  async function salvar(ignorarDuplicado: boolean) {
    setAviso(null);
    const e = validarFormPaciente(form, hoje);
    setErros(e);
    const primeiro = Object.keys(e)[0];
    if (primeiro) {
      if (["escola", "endereco", "contatoEmergencia", "observacoes"].includes(primeiro))
        setMaisAberto(true);
      requestAnimationFrame(() => document.getElementById(idDoCampo(primeiro))?.focus());
      return;
    }
    // Aviso de duplicidade antes de salvar, sem bloquear (T3), quando a lista já sabe o nascimento.
    if (!ignorarDuplicado) {
      const lista = queryClient.getQueryData<ResultadoLista>(
        chavesPacientes.lista(clinicId, "em_atendimento"),
      );
      const achado = lista?.ok
        ? acharDuplicado<PacienteResumo>(lista.pacientes, form.nome, form.nascimento)
        : null;
      if (achado?.nascimento) {
        setDuplicado({ id: achado.id, nome: achado.nome, nascimento: achado.nascimento });
        return;
      }
    }
    setSalvando(true);
    try {
      const res = await gateway.criar(paraNovoPaciente(form, clinicId, ignorarDuplicado));
      if (res.ok) {
        setDuplicado(null);
        void queryClient.invalidateQueries({ queryKey: chavesPacientes.todas });
        toast.success("Paciente salvo.", { duration: 5000 });
        setSalvoId(res.id);
        return;
      }
      if (res.erro === "duplicado" && res.duplicado) {
        setDuplicado(res.duplicado);
        return;
      }
      setAviso(res.erro === "indisponivel" ? AVISO_INDISPONIVEL : TEXTOS_CADASTRO.erroSalvar);
    } catch {
      setAviso(TEXTOS_CADASTRO.erroSalvar);
    } finally {
      setSalvando(false);
    }
  }

  const idade = idadeTexto(form.nascimento, hoje);
  const plano = pedeDadosDoPlano(form.formaPagamento);
  const cpf = pedeCpf(form.formaPagamento);

  return (
    <div className="mx-auto flex w-full max-w-[760px] flex-col gap-4 px-4 pt-5 md:px-6">
      <Link
        to="/clinica/pacientes"
        className="inline-flex min-h-11 w-fit items-center gap-2 text-base font-medium text-indigo-700 hover:underline"
      >
        <ArrowLeft size={18} aria-hidden="true" />
        Pacientes
      </Link>
      <header>
        <h1 className="text-2xl font-bold text-gray-900">{TEXTOS_CADASTRO.titulo}</h1>
        <p className="mt-1 text-base" style={{ color: COR_APOIO_FORA_DO_CARTAO }}>
          {TEXTOS_CADASTRO.apoio}
        </p>
      </header>

      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void salvar(false);
        }}
        className="flex flex-col gap-4"
      >
        {/* 1. Criança */}
        <Bloco titulo="Criança">
          <Campo id={idDoCampo("nome")} rotulo="Nome da criança" obrigatorio erro={erros.nome}>
            {(a) => (
              <input
                {...a}
                type="text"
                autoComplete="off"
                value={form.nome}
                onChange={(e) => mudar("nome", e.target.value)}
                className={CLASSE_INPUT}
                style={ESTILO_INPUT}
              />
            )}
          </Campo>
          <Campo
            id={idDoCampo("nascimento")}
            rotulo="Data de nascimento"
            obrigatorio
            erro={erros.nascimento}
          >
            {(a) => (
              <div className="flex flex-wrap items-center gap-3">
                <input
                  {...a}
                  type="date"
                  max={hoje}
                  value={form.nascimento}
                  onChange={(e) => mudar("nascimento", e.target.value)}
                  className={CLASSE_INPUT + " w-full sm:w-56"}
                  style={ESTILO_INPUT}
                />
                {idade && (
                  <span aria-live="polite" className="text-base text-gray-700">
                    Idade: {idade}
                  </span>
                )}
              </div>
            )}
          </Campo>
          <Campo
            id={idDoCampo("diagnostico")}
            rotulo="Diagnóstico ou hipótese"
            obrigatorio
            ajuda="Escreva como consta no laudo ou o que está em investigação."
            erro={erros.diagnostico}
          >
            {(a) => (
              <input
                {...a}
                type="text"
                maxLength={500}
                value={form.diagnostico}
                onChange={(e) => mudar("diagnostico", e.target.value)}
                className={CLASSE_INPUT}
                style={ESTILO_INPUT}
              />
            )}
          </Campo>
          <fieldset
            className="flex flex-col gap-2"
            aria-describedby={descritoPor(
              idDoCampo("especialidades"),
              false,
              !!erros.especialidades,
            )}
          >
            <legend className="mb-1 text-base font-medium text-gray-900">
              Especialidades
              <span className="ml-1 text-sm font-normal text-gray-700">(obrigatório)</span>
            </legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {ESPECIALIDADES.map((esp, i) => (
                <label
                  key={esp}
                  className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3"
                  style={{ border: "1px solid #DEE2E6" }}
                >
                  <input
                    id={i === 0 ? idDoCampo("especialidades") : undefined}
                    type="checkbox"
                    checked={form.especialidades.includes(esp)}
                    onChange={(e) =>
                      mudar(
                        "especialidades",
                        e.target.checked
                          ? [...form.especialidades, esp]
                          : form.especialidades.filter((x) => x !== esp),
                      )
                    }
                    className="h-5 w-5 accent-indigo-600"
                  />
                  <span className="text-base text-gray-900">{ESPECIALIDADE_ROTULO[esp]}</span>
                </label>
              ))}
            </div>
            <MensagemErro id={idDoCampo("especialidades")} erro={erros.especialidades} />
          </fieldset>
        </Bloco>

        {/* 2. Responsáveis */}
        <Bloco titulo="Responsáveis">
          {form.responsaveis.map((r, i) => (
            <fieldset
              key={i}
              className="flex flex-col gap-4 rounded-lg p-3"
              style={{ border: "1px solid #DEE2E6" }}
            >
              <legend className="px-1 text-base font-semibold text-gray-900">
                Responsável {i + 1}
              </legend>
              <Campo
                id={idDoCampo(`responsaveis.${i}.nome`)}
                rotulo="Nome do responsável"
                obrigatorio={i === 0}
                erro={erros[`responsaveis.${i}.nome`]}
              >
                {(a) => (
                  <input
                    {...a}
                    type="text"
                    autoComplete="name"
                    value={r.nome}
                    onChange={(e) => mudarResp(i, { nome: e.target.value })}
                    className={CLASSE_INPUT}
                    style={ESTILO_INPUT}
                  />
                )}
              </Campo>
              <Campo
                id={idDoCampo(`responsaveis.${i}.parentesco`)}
                rotulo="Parentesco"
                obrigatorio={i === 0}
                erro={erros[`responsaveis.${i}.parentesco`]}
              >
                {(a) => (
                  <input
                    {...a}
                    type="text"
                    value={r.parentesco}
                    onChange={(e) => mudarResp(i, { parentesco: e.target.value })}
                    className={CLASSE_INPUT}
                    style={ESTILO_INPUT}
                  />
                )}
              </Campo>
              <Campo
                id={idDoCampo(`responsaveis.${i}.celular`)}
                rotulo="Celular"
                obrigatorio={i === 0}
                erro={erros[`responsaveis.${i}.celular`]}
              >
                {(a) => (
                  <input
                    {...a}
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={r.celular}
                    onChange={(e) => mudarResp(i, { celular: e.target.value })}
                    onBlur={(e) => mudarResp(i, { celular: formatarCelular(e.target.value) })}
                    className={CLASSE_INPUT}
                    style={ESTILO_INPUT}
                  />
                )}
              </Campo>
              <Campo
                id={idDoCampo(`responsaveis.${i}.email`)}
                rotulo="E-mail"
                ajuda={TEXTOS_CADASTRO.ajudaEmail}
                erro={erros[`responsaveis.${i}.email`]}
              >
                {(a) => (
                  <input
                    {...a}
                    type="email"
                    inputMode="email"
                    autoComplete="email"
                    value={r.email}
                    onChange={(e) => mudarResp(i, { email: e.target.value })}
                    className={CLASSE_INPUT}
                    style={ESTILO_INPUT}
                  />
                )}
              </Campo>
              <div className="flex flex-col gap-1">
                <LinhaSwitch
                  id={idDoCampo(`responsaveis.${i}.legal`)}
                  rotulo="É responsável legal"
                  marcado={r.legal}
                  aoMudar={(v) => mudarResp(i, { legal: v })}
                  erroId={
                    i === 0 && erros["responsaveis.0.legal"]
                      ? `${idDoCampo("responsaveis.0.legal")}-erro`
                      : undefined
                  }
                />
                {i === 0 && (
                  <MensagemErro
                    id={idDoCampo("responsaveis.0.legal")}
                    erro={erros["responsaveis.0.legal"]}
                  />
                )}
                <LinhaSwitch
                  id={idDoCampo(`responsaveis.${i}.financeiro`)}
                  rotulo="É responsável financeiro"
                  marcado={r.financeiro}
                  aoMudar={(v) => mudarResp(i, { financeiro: v })}
                />
              </div>
              {i > 0 && (
                <button
                  type="button"
                  className={CLASSE_BOTAO_SECUNDARIO + " w-fit"}
                  style={ESTILO_BOTAO_SECUNDARIO}
                  onClick={() =>
                    setForm((f) => ({
                      ...f,
                      responsaveis: f.responsaveis.filter((_, j) => j !== i),
                    }))
                  }
                >
                  <Trash2 size={18} aria-hidden="true" />
                  Remover responsável {i + 1}
                </button>
              )}
            </fieldset>
          ))}
          {form.responsaveis.length < MAX_RESPONSAVEIS && (
            <button
              type="button"
              className={CLASSE_BOTAO_SECUNDARIO + " w-full sm:w-fit"}
              style={ESTILO_BOTAO_SECUNDARIO}
              onClick={() =>
                setForm((f) => ({
                  ...f,
                  responsaveis: [...f.responsaveis, responsavelVazio(false)],
                }))
              }
            >
              {TEXTOS_CADASTRO.adicionarResponsavel}
            </button>
          )}
        </Bloco>

        {/* 3. Forma de pagamento */}
        <Bloco titulo="Forma de pagamento">
          <fieldset
            className="flex flex-col gap-2"
            aria-describedby={descritoPor(
              idDoCampo("formaPagamento"),
              false,
              !!erros.formaPagamento,
            )}
          >
            <legend className="mb-1 text-base font-medium text-gray-900">
              Como a família paga
              <span className="ml-1 text-sm font-normal text-gray-700">(obrigatório)</span>
            </legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(Object.keys(FORMA_PAGAMENTO_ROTULO) as FormaPagamento[]).map((fp, i) => (
                <label
                  key={fp}
                  className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3"
                  style={{
                    border: form.formaPagamento === fp ? "2px solid #4F46E5" : "1px solid #DEE2E6",
                  }}
                >
                  <input
                    id={i === 0 ? idDoCampo("formaPagamento") : undefined}
                    type="radio"
                    name="formaPagamento"
                    value={fp}
                    checked={form.formaPagamento === fp}
                    onChange={() => mudar("formaPagamento", fp)}
                    className="h-5 w-5 accent-indigo-600"
                  />
                  <span className="text-base text-gray-900">{FORMA_PAGAMENTO_ROTULO[fp]}</span>
                </label>
              ))}
            </div>
            <MensagemErro id={idDoCampo("formaPagamento")} erro={erros.formaPagamento} />
          </fieldset>
          {plano && (
            <>
              <Campo id={idDoCampo("plano")} rotulo="Plano de saúde" erro={erros.plano}>
                {(a) => (
                  <input
                    {...a}
                    type="text"
                    value={form.plano}
                    onChange={(e) => mudar("plano", e.target.value)}
                    className={CLASSE_INPUT}
                    style={ESTILO_INPUT}
                  />
                )}
              </Campo>
              <Campo
                id={idDoCampo("carteirinha")}
                rotulo="Número da carteirinha"
                ajuda="Sem a carteirinha, o paciente é salvo, mas as sessões pelo plano só podem ser marcadas depois."
                erro={erros.carteirinha}
              >
                {(a) => (
                  <input
                    {...a}
                    type="text"
                    inputMode="numeric"
                    maxLength={20}
                    value={form.carteirinha}
                    onChange={(e) => mudar("carteirinha", e.target.value)}
                    className={CLASSE_INPUT}
                    style={ESTILO_INPUT}
                  />
                )}
              </Campo>
              <Campo
                id={idDoCampo("validadeCarteirinha")}
                rotulo="Validade da carteirinha"
                erro={erros.validadeCarteirinha}
              >
                {(a) => (
                  <input
                    {...a}
                    type="date"
                    value={form.validadeCarteirinha}
                    onChange={(e) => mudar("validadeCarteirinha", e.target.value)}
                    className={CLASSE_INPUT + " w-full sm:w-56"}
                    style={ESTILO_INPUT}
                  />
                )}
              </Campo>
            </>
          )}
          {cpf && (
            <Campo
              id={idDoCampo("cpf")}
              rotulo="CPF da criança"
              ajuda="Preencha se a família precisa de recibo."
              erro={erros.cpf}
            >
              {(a) => (
                <input
                  {...a}
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={14}
                  value={form.cpf}
                  onChange={(e) => mudar("cpf", e.target.value)}
                  className={CLASSE_INPUT + " w-full sm:w-56"}
                  style={ESTILO_INPUT}
                />
              )}
            </Campo>
          )}
        </Bloco>

        {/* 4. Mais informações (recolhido) */}
        <Collapsible
          open={maisAberto}
          onOpenChange={setMaisAberto}
          className={CLASSE_CARTAO}
          style={ESTILO_CARTAO}
        >
          <CollapsibleTrigger className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-4 py-3 text-left text-lg font-semibold text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600">
            Mais informações
            <ChevronDown
              size={20}
              aria-hidden="true"
              className={maisAberto ? "rotate-180 transition-transform" : "transition-transform"}
            />
          </CollapsibleTrigger>
          <CollapsibleContent>
            <fieldset className="flex flex-col gap-4 px-4 pb-4">
              <legend className="sr-only">Mais informações</legend>
              <Campo id={idDoCampo("escola")} rotulo="Escola">
                {(a) => (
                  <input
                    {...a}
                    type="text"
                    value={form.escola}
                    onChange={(e) => mudar("escola", e.target.value)}
                    className={CLASSE_INPUT}
                    style={ESTILO_INPUT}
                  />
                )}
              </Campo>
              <Campo id={idDoCampo("endereco")} rotulo="Endereço">
                {(a) => (
                  <input
                    {...a}
                    type="text"
                    autoComplete="street-address"
                    value={form.endereco}
                    onChange={(e) => mudar("endereco", e.target.value)}
                    className={CLASSE_INPUT}
                    style={ESTILO_INPUT}
                  />
                )}
              </Campo>
              <Campo id={idDoCampo("contatoEmergencia")} rotulo="Contato de emergência">
                {(a) => (
                  <input
                    {...a}
                    type="text"
                    value={form.contatoEmergencia}
                    onChange={(e) => mudar("contatoEmergencia", e.target.value)}
                    className={CLASSE_INPUT}
                    style={ESTILO_INPUT}
                  />
                )}
              </Campo>
              <Campo id={idDoCampo("observacoes")} rotulo="Observações de rotina">
                {(a) => (
                  <textarea
                    {...a}
                    rows={3}
                    value={form.observacoes}
                    onChange={(e) => mudar("observacoes", e.target.value)}
                    className={CLASSE_INPUT + " h-auto min-h-24 py-2"}
                    style={ESTILO_INPUT}
                  />
                )}
              </Campo>
            </fieldset>
          </CollapsibleContent>
        </Collapsible>

        {duplicado && (
          <div
            ref={duplicadoRef}
            tabIndex={-1}
            role="alert"
            className="flex flex-col gap-3 rounded-xl px-4 py-4"
            style={{ background: "#FFFBEB", border: "1px solid #FDE68A" }}
          >
            <p className="text-base font-medium" style={{ color: "#92400E" }}>
              {textoDuplicado(duplicado.nome, duplicado.nascimento)}
            </p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Link
                to="/clinica/pacientes/$pacienteId"
                params={{ pacienteId: duplicado.id }}
                className={CLASSE_BOTAO_SECUNDARIO}
                style={ESTILO_BOTAO_SECUNDARIO}
              >
                {TEXTOS_CADASTRO.abrirExistente}
              </Link>
              <button
                type="button"
                className={CLASSE_BOTAO_PRIMARIO}
                disabled={salvando}
                onClick={() => void salvar(true)}
              >
                {TEXTOS_CADASTRO.outraCrianca}
              </button>
            </div>
          </div>
        )}

        {aviso && (
          <div ref={avisoRef} tabIndex={-1}>
            <AvisoInline tom={aviso === AVISO_INDISPONIVEL ? "atencao" : "erro"}>
              {aviso}
            </AvisoInline>
          </div>
        )}

        {/* Rodapé fixo, acima da barra inferior do celular */}
        <div className="sticky bottom-[calc(56px+env(safe-area-inset-bottom))] z-30 -mx-4 flex flex-col-reverse gap-2 border-t border-gray-200 bg-white px-4 py-3 sm:flex-row sm:justify-end md:bottom-0 md:mx-0 md:rounded-t-xl">
          <Link
            to="/clinica/pacientes"
            className={CLASSE_BOTAO_SECUNDARIO}
            style={ESTILO_BOTAO_SECUNDARIO}
          >
            {TEXTOS_CADASTRO.cancelar}
          </Link>
          <button
            type="submit"
            className={CLASSE_BOTAO_PRIMARIO}
            disabled={salvando}
            aria-busy={salvando || undefined}
          >
            {salvando ? "Salvando..." : TEXTOS_CADASTRO.salvar}
          </button>
        </div>
      </form>

      <Dialog
        open={!!salvoId}
        onOpenChange={(aberto) => {
          if (!aberto && salvoId)
            void navigate({
              to: "/clinica/pacientes/$pacienteId",
              params: { pacienteId: salvoId },
            });
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-lg font-bold leading-snug text-gray-900">
              {TEXTOS_CADASTRO.salvoPergunta}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {TEXTOS_CADASTRO.salvoPergunta}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              className={CLASSE_BOTAO_SECUNDARIO}
              style={ESTILO_BOTAO_SECUNDARIO}
              onClick={() =>
                salvoId &&
                void navigate({
                  to: "/clinica/pacientes/$pacienteId",
                  params: { pacienteId: salvoId },
                })
              }
            >
              {TEXTOS_CADASTRO.agoraNao}
            </button>
            {/* Abre o "Novo agendamento" (T8) na Agenda, com a criança já escolhida. */}
            <button
              type="button"
              className={CLASSE_BOTAO_PRIMARIO}
              onClick={() =>
                void navigate({
                  to: "/clinica/agenda",
                  search: salvoId ? { paciente: salvoId } : {},
                })
              }
            >
              {TEXTOS_CADASTRO.marcarSessoes}
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Bloco({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <fieldset className={CLASSE_CARTAO + " flex min-w-0 flex-col gap-4 p-4"} style={ESTILO_CARTAO}>
      <legend className="float-left mb-1 w-full text-lg font-semibold text-gray-900">
        {titulo}
      </legend>
      {children}
    </fieldset>
  );
}

function LinhaSwitch({
  id,
  rotulo,
  marcado,
  aoMudar,
  erroId,
}: {
  id: string;
  rotulo: string;
  marcado: boolean;
  aoMudar: (v: boolean) => void;
  erroId?: string;
}) {
  return (
    <div className="flex min-h-11 items-center justify-between gap-3">
      <label htmlFor={id} className="flex-1 cursor-pointer py-2 text-base text-gray-900">
        {rotulo}
      </label>
      <Switch
        id={id}
        checked={marcado}
        onCheckedChange={aoMudar}
        aria-describedby={erroId}
        aria-invalid={erroId ? true : undefined}
      />
    </div>
  );
}
