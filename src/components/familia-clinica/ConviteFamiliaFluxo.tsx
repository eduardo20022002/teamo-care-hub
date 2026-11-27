// T6: aceite do convite da clínica com consentimento (lado da família).
// Regras: nenhuma opção pré-marcada (caixa nem criança); só o dono da criança
// aceita (responsável legal); mostra qual clínica, a finalidade, o que ela verá
// e como desfazer. A gravação do consentimento é plugável (LinkConsentRecorder
// atrás de gateway.acceptInvite; S4 redesenha o registro).
import { useEffect, useId, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Building2, CheckCircle2, Clock, Eye, EyeOff, Info, Phone, Smartphone } from "lucide-react";
import { CLINIC_LINK_CONSENT_FULL_TEXT } from "@/lib/clinic-link-consent-terms";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import type {
  AcceptLinkResult,
  ChildChoice,
  FamiliaClinicaGateway,
  FamilyChildOption,
  FamilyLinkInvitePreview,
} from "@/lib/familia-clinica/contrato";
import {
  CONSENTIMENTO_INICIAL,
  dataCurta,
  dataNascimento,
  decisoesDoConsentimento,
  podeAceitar,
  textoIdade,
  type EstadoConsentimento,
} from "@/lib/familia-clinica/regras";
import { T, TERMO_VINCULO, termoVinculoTexto } from "@/lib/familia-clinica/textos";
import { Aviso, Botao, COR, PrototipoSelo } from "./ui";

type Passo = "consentimento" | "crianca" | "pronto" | "agora_nao";

export function ConviteFamiliaFluxo({
  token,
  gateway,
  onVerAgenda,
  onEntrarComOutroEmail,
  onIrParaInicio,
}: {
  token: string;
  gateway: FamiliaClinicaGateway;
  onVerAgenda: () => void;
  onEntrarComOutroEmail: () => void;
  /** Design (R4): toda tela sem ação tem saída. */
  onIrParaInicio: () => void;
}) {
  const convite = useQuery({
    queryKey: ["familia-clinica", "convite", gateway.kind, token],
    queryFn: () => gateway.getInvite(token),
    retry: 1,
  });
  const [passo, setPasso] = useState<Passo>("consentimento");
  const [consent, setConsent] = useState<EstadoConsentimento>(CONSENTIMENTO_INICIAL);
  const [resultado, setResultado] = useState<Extract<AcceptLinkResult, { ok: true }> | null>(null);
  const tituloRef = useRef<HTMLHeadingElement>(null);

  // Foco no título a cada passo (leitor de tela anuncia a nova etapa).
  useEffect(() => {
    tituloRef.current?.focus();
  }, [passo, convite.data?.state]);

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 px-4 py-5">
      {gateway.kind === "prototipo" && <PrototipoSelo />}
      {convite.isLoading ? (
        <div aria-busy="true" className="flex flex-col gap-3">
          <Skeleton className="h-8 w-3/4" />
          <Skeleton className="h-40 w-full rounded-2xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
        </div>
      ) : convite.isError || !convite.data ? (
        <Aviso
          tom="atencao"
          role="alert"
          acao={
            <Botao variante="secundario" onClick={() => convite.refetch()}>
              {T.tentarDeNovo}
            </Botao>
          }
        >
          Não conseguimos carregar o convite. Tente de novo.
        </Aviso>
      ) : convite.data.state !== "valido" || !convite.data.viewerCanAccept ? (
        <EstadoConvite
          convite={convite.data}
          tituloRef={tituloRef}
          onEntrarComOutroEmail={onEntrarComOutroEmail}
          onIrParaInicio={onIrParaInicio}
        />
      ) : passo === "consentimento" ? (
        <Consentimento
          convite={convite.data}
          consent={consent}
          onChange={setConsent}
          tituloRef={tituloRef}
          onAceitar={() => setPasso("crianca")}
          onAgoraNao={() => setPasso("agora_nao")}
          textoTermo={gateway.kind === "servidor" ? CLINIC_LINK_CONSENT_FULL_TEXT : null}
        />
      ) : passo === "crianca" ? (
        <EscolherCrianca
          token={token}
          gateway={gateway}
          convite={convite.data}
          consent={consent}
          tituloRef={tituloRef}
          onVoltar={() => setPasso("consentimento")}
          onPronto={(r) => {
            setResultado(r);
            setPasso("pronto");
          }}
          onVerAgenda={onVerAgenda}
        />
      ) : passo === "agora_nao" ? (
        <Cabeca titulo={convite.data.clinicName} tituloRef={tituloRef}>
          <p className="text-[17px] leading-snug" style={{ color: COR.texto }} data-testid="e4">
            {T.e4(convite.data.clinicName, dataCurta(convite.data.expiresAt))}
          </p>
          <Botao variante="secundario" onClick={() => setPasso("consentimento")}>
            {T.voltar}
          </Botao>
        </Cabeca>
      ) : (
        <div className="flex flex-col items-center gap-4 text-center" data-testid="convite-pronto">
          <div
            className="flex h-16 w-16 items-center justify-center rounded-full"
            style={{ background: "#F0FDF4" }}
          >
            <CheckCircle2 size={36} color="#15803D" aria-hidden="true" />
          </div>
          <h1
            ref={tituloRef}
            tabIndex={-1}
            className="text-[22px] font-extrabold outline-none"
            style={{ color: COR.texto }}
          >
            {T.prontoTitulo(resultado?.clinicName ?? convite.data.clinicName)}
          </h1>
          <p className="text-[17px]" style={{ color: COR.texto }}>
            {T.prontoTexto(resultado?.childName ?? "sua criança")}
          </p>
          <Botao onClick={onVerAgenda}>{T.verAgenda}</Botao>
          <Botao variante="link" onClick={onIrParaInicio}>
            {T.irParaInicio}
          </Botao>
        </div>
      )}
    </div>
  );
}

function Cabeca({
  titulo,
  tituloRef,
  children,
}: {
  titulo: string;
  tituloRef: React.RefObject<HTMLHeadingElement | null>;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <div
          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px]"
          style={{ background: COR.fundoSuave }}
        >
          <Building2 size={24} color={COR.primaria} aria-hidden="true" />
        </div>
        <h1
          ref={tituloRef}
          tabIndex={-1}
          className="text-[21px] font-extrabold leading-tight outline-none"
          style={{ color: COR.texto }}
        >
          {titulo}
        </h1>
      </div>
      {children}
    </div>
  );
}

function EstadoConvite({
  convite,
  tituloRef,
  onEntrarComOutroEmail,
  onIrParaInicio,
}: {
  convite: FamilyLinkInvitePreview;
  tituloRef: React.RefObject<HTMLHeadingElement | null>;
  onEntrarComOutroEmail: () => void;
  onIrParaInicio: () => void;
}) {
  const c = convite.clinicName || "clínica";
  const irParaInicio = (
    <Botao variante="secundario" onClick={onIrParaInicio} data-testid="ir-inicio">
      {T.irParaInicio}
    </Botao>
  );
  if (convite.state === "valido" && !convite.viewerCanAccept) {
    return (
      <Cabeca titulo={T.conviteTitulo(c)} tituloRef={tituloRef}>
        <Aviso role="status">{T.soDonoAceita(convite.ownerFirstName)}</Aviso>
        {irParaInicio}
      </Cabeca>
    );
  }
  if (convite.state === "outro_email") {
    return (
      <Cabeca titulo={T.e2Titulo} tituloRef={tituloRef}>
        <p className="text-[17px] leading-snug" style={{ color: COR.texto }} data-testid="e2">
          {T.e2(convite.invitedEmailMasked)}
        </p>
        {convite.viewerEmailMasked && (
          <p className="text-[16px]" style={{ color: COR.apoioFora }}>
            {T.e2VoceEntrou(convite.viewerEmailMasked)}
          </p>
        )}
        <Botao onClick={onEntrarComOutroEmail}>{T.e2Entrar(convite.invitedEmailMasked)}</Botao>
        <Botao variante="secundario" onClick={onIrParaInicio} data-testid="ir-inicio">
          {T.voltarAoInicio}
        </Botao>
      </Cabeca>
    );
  }
  const contato = (convite.clinicPhone || convite.clinicEmail) && (
    <div className="flex flex-col gap-2">
      {convite.clinicPhone && (
        <a
          href={`tel:${convite.clinicPhone.replace(/[^\d+]/g, "")}`}
          className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-[#4F46E5] bg-white px-4 text-[16px] font-semibold text-[#4F46E5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5]"
        >
          <Phone size={18} aria-hidden="true" />
          {T.ligarPara(c)}
        </a>
      )}
      {convite.clinicEmail && (
        <p className="text-[16px]" style={{ color: COR.apoioFora }}>
          E-mail: {convite.clinicEmail}
        </p>
      )}
    </div>
  );
  if (convite.state === "usado") {
    return (
      <Cabeca titulo="Convite já aceito" tituloRef={tituloRef}>
        <p className="text-[17px]" style={{ color: COR.texto }} data-testid="e3">
          {T.e3}
        </p>
        {contato}
        {irParaInicio}
      </Cabeca>
    );
  }
  if (convite.state === "vencido" || convite.state === "cancelado") {
    return (
      <Cabeca titulo="Convite vencido" tituloRef={tituloRef}>
        <p className="flex gap-2 text-[17px]" style={{ color: COR.texto }} data-testid="e1">
          <Clock size={20} aria-hidden="true" className="mt-1 shrink-0" color={COR.alertaTexto} />
          {T.e1(c)}
        </p>
        {contato}
        {irParaInicio}
      </Cabeca>
    );
  }
  return (
    <Cabeca titulo="Convite não encontrado" tituloRef={tituloRef}>
      <p className="text-[17px]" style={{ color: COR.texto }}>
        {T.naoEncontrado}
      </p>
      {irParaInicio}
    </Cabeca>
  );
}

function Bloco({
  titulo,
  itens,
  icone,
}: {
  titulo: string;
  itens: readonly string[];
  icone: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border bg-white p-4" style={{ borderColor: COR.borda }}>
      <h2
        className="mb-2 flex items-center gap-2 text-[17px] font-bold"
        style={{ color: COR.texto }}
      >
        {icone}
        {titulo}
      </h2>
      <ul className="list-disc pl-5 text-[16px] leading-snug" style={{ color: COR.texto }}>
        {itens.map((i) => (
          <li key={i}>{i}</li>
        ))}
      </ul>
    </div>
  );
}

function Consentimento({
  convite,
  consent,
  onChange,
  tituloRef,
  onAceitar,
  onAgoraNao,
  textoTermo,
}: {
  convite: FamilyLinkInvitePreview;
  consent: EstadoConsentimento;
  onChange: (c: EstadoConsentimento) => void;
  tituloRef: React.RefObject<HTMLHeadingElement | null>;
  onAceitar: () => void;
  onAgoraNao: () => void;
  /** Texto do termo gravado no livro (S4) quando ligado ao servidor. */
  textoTermo: string | null;
}) {
  const [termoAberto, setTermoAberto] = useState(false);
  const [avisoCaixa, setAvisoCaixa] = useState(false);
  const caixaId = useId();
  const motivoId = useId();
  const declaracaoId = useId();
  const habilitado = podeAceitar(consent);
  const c = convite.clinicName;

  return (
    <Cabeca titulo={T.conviteTitulo(c)} tituloRef={tituloRef}>
      <Bloco
        titulo={T.blocoMostra}
        itens={T.blocoMostraItens}
        icone={<Smartphone size={18} aria-hidden="true" color={COR.primaria} />}
      />
      <Bloco
        titulo={T.blocoVe}
        itens={T.blocoVeItens}
        icone={<Eye size={18} aria-hidden="true" color={COR.primaria} />}
      />
      <Bloco
        titulo={T.blocoNaoVe}
        itens={T.blocoNaoVeItens}
        icone={<EyeOff size={18} aria-hidden="true" color={COR.primaria} />}
      />

      <div className="flex flex-col gap-2">
        <label
          htmlFor={caixaId}
          className="flex min-h-[44px] cursor-pointer items-start gap-3 rounded-2xl border bg-white p-3"
          style={{ borderColor: consent.vinculoClinica ? COR.primaria : "#8A9199" }}
        >
          <input
            id={caixaId}
            type="checkbox"
            checked={consent.vinculoClinica}
            onChange={(e) => {
              onChange({ ...consent, vinculoClinica: e.target.checked });
              setAvisoCaixa(false);
            }}
            className="mt-0.5 h-6 w-6 shrink-0 accent-[#4F46E5]"
            data-testid="caixa-vinculo"
          />
          <span className="text-[16px] leading-snug" style={{ color: COR.texto }}>
            {T.caixaVinculo(c)}
            <span className="mt-1 block text-[14px] font-semibold" style={{ color: COR.apoio }}>
              {T.caixaVinculoObrigatoria}
            </span>
          </span>
        </label>
        {/* Caixa 2 (plano de saúde) só na fatia 2 (A15, DX-14): não aparece aqui. */}
        <button
          type="button"
          onClick={() => setTermoAberto(true)}
          className="min-h-[44px] self-start text-left text-[16px] font-semibold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5]"
          style={{ color: COR.primaria }}
        >
          {T.lerTermo}
        </button>
      </div>

      <p
        id={declaracaoId}
        className="flex gap-2 text-[15px] leading-snug"
        style={{ color: COR.apoioFora }}
      >
        <Info size={18} aria-hidden="true" className="mt-0.5 shrink-0" />
        {T.declaracaoResponsavel}
      </p>

      <div className="flex flex-col gap-2">
        <Botao
          aria-disabled={!habilitado}
          aria-describedby={habilitado ? declaracaoId : `${motivoId} ${declaracaoId}`}
          className={habilitado ? "" : "bg-[#C7D2FE] text-[#3730A3] hover:bg-[#C7D2FE]"}
          onClick={() => (habilitado ? onAceitar() : setAvisoCaixa(true))}
          data-testid="aceitar"
        >
          {T.aceitar}
        </Botao>
        <p
          id={motivoId}
          className={habilitado ? "sr-only" : "text-[15px]"}
          style={{ color: avisoCaixa ? COR.alertaTexto : COR.apoioFora }}
          role={avisoCaixa ? "alert" : undefined}
        >
          {habilitado ? "" : T.motivoDesabilitado}
        </p>
        <Botao variante="secundario" onClick={onAgoraNao}>
          {T.agoraNao}
        </Botao>
      </div>
      <p className="text-center text-[15px]" style={{ color: COR.apoioFora }}>
        {T.podeDesfazer}
      </p>

      <Sheet open={termoAberto} onOpenChange={setTermoAberto}>
        <SheetContent side="bottom" className="max-h-[85dvh] overflow-y-auto rounded-t-2xl">
          <SheetHeader className="text-left">
            <SheetTitle>Termo de conexão com a clínica</SheetTitle>
            <SheetDescription>
              {convite.term ? `Versão ${convite.term.version}` : "Versão 1, de 27/11/2026"}
            </SheetDescription>
          </SheetHeader>
          <pre
            className="mt-3 whitespace-pre-wrap font-sans text-[16px] leading-relaxed"
            style={{ color: COR.texto }}
          >
            {textoTermo ?? termoVinculoTexto(c)}
          </pre>
          <Botao className="mt-4" onClick={() => setTermoAberto(false)}>
            Fechar
          </Botao>
        </SheetContent>
      </Sheet>
    </Cabeca>
  );
}

function EscolherCrianca({
  token,
  gateway,
  convite,
  consent,
  tituloRef,
  onVoltar,
  onPronto,
  onVerAgenda,
}: {
  token: string;
  gateway: FamiliaClinicaGateway;
  convite: FamilyLinkInvitePreview;
  consent: EstadoConsentimento;
  tituloRef: React.RefObject<HTMLHeadingElement | null>;
  onVoltar: () => void;
  onPronto: (r: Extract<AcceptLinkResult, { ok: true }>) => void;
  onVerAgenda: () => void;
}) {
  const criancas = useQuery({
    queryKey: ["familia-clinica", "criancas-convite", gateway.kind, token],
    queryFn: () => gateway.listMyChildrenForInvite(token),
  });
  // Nenhuma criança vem pré-selecionada (UX-F1-03).
  const [escolha, setEscolha] = useState<string | null>(null);
  const [faltaEscolha, setFaltaEscolha] = useState(false);
  const [erro, setErro] = useState<null | "rede" | "ja_conectada" | "outro">(null);
  const [enviando, setEnviando] = useState(false);
  const grupoId = useId();
  const erroEscolhaId = useId();
  const erroRef = useRef<HTMLDivElement>(null);
  const agora = new Date();
  const c = convite.clinicName;
  const lista: FamilyChildOption[] = criancas.data ?? [];
  const escolhida = lista.find((x) => x.id === escolha) ?? null;
  const NOVA = "__criar_do_cadastro__";

  useEffect(() => {
    if (erro) erroRef.current?.focus();
  }, [erro]);

  async function conectar() {
    if (!escolha) {
      setFaltaEscolha(true);
      return;
    }
    if (escolhida?.alreadyLinkedToThisClinic) {
      setErro("ja_conectada");
      return;
    }
    const child: ChildChoice =
      escolha === NOVA
        ? { kind: "criar_do_cadastro_da_clinica" }
        : { kind: "existente", childId: escolha };
    setEnviando(true);
    setErro(null);
    let r: AcceptLinkResult;
    try {
      r = await gateway.acceptInvite({
        inviteToken: token,
        child,
        decisions: decisoesDoConsentimento(consent, 1),
        termKind: TERMO_VINCULO.kind,
        termVersion: convite.term?.version ?? TERMO_VINCULO.version,
        termSha256: convite.term?.sha256,
        guardianDeclaration: true,
      });
    } catch {
      r = { ok: false, code: "NETWORK" };
    }
    setEnviando(false);
    if (r.ok) onPronto(r);
    else
      setErro(
        r.code === "NETWORK" ? "rede" : r.code === "ALREADY_LINKED" ? "ja_conectada" : "outro",
      );
  }

  const opcoes = [
    ...lista.map((x) => ({
      id: x.id,
      titulo: x.name,
      apoio: textoIdade(x.birthDate, agora),
    })),
    ...(convite.patientPreview ? [{ id: NOVA, titulo: T.criarDoCadastro, apoio: "" }] : []),
  ];

  return (
    <Cabeca titulo={T.escolherTitulo(c)} tituloRef={tituloRef}>
      <p className="text-[16px]" style={{ color: COR.apoioFora }}>
        {T.escolherApoio(c)}
      </p>
      {erro && (
        <div ref={erroRef} tabIndex={-1} className="outline-none">
          {erro === "ja_conectada" ? (
            <Aviso
              role="alert"
              acao={
                <Botao variante="secundario" onClick={onVerAgenda}>
                  {T.verAgenda}
                </Botao>
              }
            >
              {T.e6(escolhida?.name ?? "A criança", c)}
            </Aviso>
          ) : (
            <Aviso tom="atencao" role="alert">
              {erro === "rede" ? T.e5 : T.e5}
            </Aviso>
          )}
        </div>
      )}
      {criancas.isLoading ? (
        <Skeleton className="h-32 w-full rounded-2xl" />
      ) : (
        <div
          role="radiogroup"
          aria-labelledby={grupoId}
          aria-describedby={faltaEscolha ? erroEscolhaId : undefined}
          className="flex flex-col gap-2"
        >
          <span id={grupoId} className="sr-only">
            {T.escolherTitulo(c)}
          </span>
          {opcoes.map((o) => {
            const ativo = escolha === o.id;
            return (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={ativo}
                onClick={() => {
                  setEscolha(o.id);
                  setFaltaEscolha(false);
                  setErro(null);
                }}
                className="flex min-h-[56px] items-center gap-3 rounded-2xl border bg-white p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5]"
                style={{
                  borderColor: ativo ? COR.primaria : "#8A9199",
                  borderWidth: ativo ? 2 : 1,
                }}
                data-testid="opcao-crianca"
              >
                <span
                  aria-hidden="true"
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2"
                  style={{ borderColor: ativo ? COR.primaria : "#8A9199" }}
                >
                  {ativo && (
                    <span className="h-3 w-3 rounded-full" style={{ background: COR.primaria }} />
                  )}
                </span>
                <span className="flex flex-col">
                  <span className="text-[17px] font-semibold" style={{ color: COR.texto }}>
                    {o.titulo}
                  </span>
                  {o.apoio && (
                    <span className="text-[15px]" style={{ color: COR.apoio }}>
                      {o.apoio}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
      {escolha === NOVA && convite.patientPreview && (
        <Aviso role="status">
          {T.criarDoCadastroConfirma(
            convite.patientPreview.name,
            dataNascimento(convite.patientPreview.birthDate),
          )}
        </Aviso>
      )}
      {faltaEscolha && (
        <p
          id={erroEscolhaId}
          role="alert"
          className="text-[15px]"
          style={{ color: COR.alertaTexto }}
        >
          {T.escolhaACrianca}
        </p>
      )}
      <Botao onClick={conectar} disabled={enviando} aria-busy={enviando} data-testid="conectar">
        {erro === "rede" ? T.tentarDeNovo : T.conectar}
      </Botao>
      <Botao variante="secundario" onClick={onVoltar} disabled={enviando}>
        {T.voltar}
      </Botao>
    </Cabeca>
  );
}
