// T5. Convite à família (lado da clínica). Cria o convite e mostra o link
// para copiar junto com o texto do WhatsApp (sem nome da criança).

import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { Copy } from "lucide-react";
import type { ConviteFamilia, Responsavel } from "./pacientes-contrato";
import { usePacientesGateway } from "./pacientes-gateway";
import {
  AVISO_INDISPONIVEL,
  TEXTOS_CONVITE,
  TEXTOS_FAMILIA,
  TEXTOS_FICHA,
  mascararEmail,
  textoConviteAtivo,
  textoConviteCriado,
  textoWhatsApp,
  tituloConvite,
  validarEmail,
} from "./pacientes";
import {
  AvisoInline,
  CLASSE_BOTAO_PRIMARIO,
  CLASSE_BOTAO_SECUNDARIO,
  CLASSE_INPUT,
  ESTILO_BOTAO_SECUNDARIO,
  ESTILO_INPUT,
  JanelaAdaptavel,
  MensagemErro,
  descritoPor,
} from "./pacientes-ui";

const OUTRO = "__outro__";

/** Copia o texto; devolve false se o navegador não deixar. */
export async function copiarTexto(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    return false;
  }
}

/** Bloco com o texto pronto e o botão "Copiar link" (copia o texto todo). */
export function BlocoLinkConvite({ nomeClinica, link }: { nomeClinica: string; link: string }) {
  const texto = textoWhatsApp(nomeClinica, link);
  const [aviso, setAviso] = useState("");
  return (
    <div className="flex flex-col gap-3">
      <p
        className="select-all break-words rounded-lg px-3 py-3 text-base text-gray-900"
        style={{ background: "#F8F9FA", border: "1px solid #DEE2E6" }}
      >
        {texto}
      </p>
      <button
        type="button"
        className={CLASSE_BOTAO_PRIMARIO}
        onClick={async () => {
          if (await copiarTexto(texto)) {
            toast.success(TEXTOS_CONVITE.linkCopiado, { duration: 5000 });
            setAviso(TEXTOS_CONVITE.linkCopiado);
          } else {
            setAviso(TEXTOS_CONVITE.naoCopiou);
          }
        }}
      >
        <Copy size={18} aria-hidden="true" />
        {TEXTOS_CONVITE.copiarLink}
      </button>
      <p aria-live="polite" className="text-sm text-gray-700">
        {aviso}
      </p>
    </div>
  );
}

type Etapa = "ativo" | "formulario" | "sucesso";

export function ConviteFamiliaDialog({
  aberto,
  aoMudar,
  clinicId,
  pacienteId,
  nomeCrianca,
  nomeClinica,
  responsaveis,
  conviteAtivo,
  aoCriar,
}: {
  aberto: boolean;
  aoMudar: (aberto: boolean) => void;
  clinicId: string;
  pacienteId: string;
  nomeCrianca: string;
  nomeClinica: string;
  responsaveis: Responsavel[] | undefined;
  conviteAtivo: ConviteFamilia | null | undefined;
  aoCriar: (convite: ConviteFamilia) => void;
}) {
  const gateway = usePacientesGateway();
  const base = useId();
  const comEmail = (responsaveis ?? []).filter((r) => r.email);
  const semEmail = (responsaveis ?? []).length > 0 && comEmail.length === 0;

  const [etapa, setEtapa] = useState<Etapa>("formulario");
  const [ativo, setAtivo] = useState<ConviteFamilia | null>(null);
  const [escolha, setEscolha] = useState<string>("");
  const [outroEmail, setOutroEmail] = useState("");
  const [erroEmail, setErroEmail] = useState<string | undefined>();
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [criado, setCriado] = useState<{ link: string; emailMascarado: string } | null>(null);

  // Ao abrir, recomeça do estado certo.
  useEffect(() => {
    if (!aberto) return;
    setAtivo(conviteAtivo ?? null);
    setEtapa(conviteAtivo ? "ativo" : "formulario");
    setEscolha(comEmail[0]?.id ?? OUTRO);
    setOutroEmail("");
    setErroEmail(undefined);
    setAviso(null);
    setCriado(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto]);

  const emailEscolhido =
    escolha === OUTRO ? outroEmail.trim() : (comEmail.find((r) => r.id === escolha)?.email ?? "");

  async function criar(substituirAtivo: boolean) {
    setAviso(null);
    const erro = !emailEscolhido
      ? "Escreva o e-mail do responsável."
      : validarEmail(emailEscolhido);
    if (erro) {
      setErroEmail(erro);
      document.getElementById(`${base}-outro`)?.focus();
      return;
    }
    setErroEmail(undefined);
    setEnviando(true);
    try {
      const res = await gateway.criarConvite({
        clinicId,
        pacienteId,
        email: emailEscolhido.toLowerCase(),
        guardianId: escolha === OUTRO ? null : escolha,
        substituirAtivo,
      });
      if (res.ok) {
        setCriado({ link: res.link, emailMascarado: res.emailMascarado });
        setEtapa("sucesso");
        aoCriar({
          id: res.id,
          emailMascarado: res.emailMascarado,
          expiraEm: res.expiraEm,
          criadoEm: new Date().toISOString(),
          link: res.link,
        });
        return;
      }
      if (res.erro === "convite_ativo" && res.conviteAtivo) {
        setAtivo(res.conviteAtivo);
        setEtapa("ativo");
        return;
      }
      setAviso(res.erro === "indisponivel" ? AVISO_INDISPONIVEL : TEXTOS_CONVITE.erro);
    } catch {
      setAviso(TEXTOS_CONVITE.erro);
    } finally {
      setEnviando(false);
    }
  }

  const idEmail = `${base}-outro`;

  return (
    <JanelaAdaptavel
      aberta={aberto}
      aoMudar={aoMudar}
      titulo={tituloConvite(nomeCrianca)}
      descricao={etapa === "formulario" ? TEXTOS_CONVITE.apoio : undefined}
    >
      {etapa === "ativo" && ativo && (
        <div className="flex flex-col gap-4">
          <p className="text-base text-gray-900">{textoConviteAtivo(ativo.expiraEm)}</p>
          {ativo.link ? (
            <BlocoLinkConvite nomeClinica={nomeClinica} link={ativo.link} />
          ) : (
            <p className="text-base text-gray-700">{TEXTOS_FAMILIA.linkSoNaCriacao}</p>
          )}
          <button
            type="button"
            className={CLASSE_BOTAO_SECUNDARIO}
            style={ESTILO_BOTAO_SECUNDARIO}
            onClick={() => setEtapa("formulario")}
          >
            {TEXTOS_CONVITE.criarNovo}
          </button>
        </div>
      )}

      {etapa === "formulario" && (
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void criar(!!ativo);
          }}
          noValidate
        >
          <fieldset className="flex flex-col gap-2">
            <legend
              className={
                comEmail.length > 0 ? "mb-1 text-base font-medium text-gray-900" : "sr-only"
              }
            >
              {TEXTOS_CONVITE.campoEmail}
            </legend>
            {semEmail && <p className="text-base text-gray-700">{TEXTOS_FICHA.semEmail}</p>}
            {comEmail.map((r) => (
              <label
                key={r.id}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-2"
                style={{ border: "1px solid #DEE2E6" }}
              >
                <input
                  type="radio"
                  name={`${base}-email`}
                  value={r.id}
                  checked={escolha === r.id}
                  onChange={() => setEscolha(r.id)}
                  className="h-5 w-5 accent-indigo-600"
                />
                <span className="min-w-0 break-words text-base text-gray-900">
                  {r.nome} ({r.parentesco}): {mascararEmail(r.email)}
                </span>
              </label>
            ))}
            {comEmail.length > 0 && (
              <label
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-2"
                style={{ border: "1px solid #DEE2E6" }}
              >
                <input
                  type="radio"
                  name={`${base}-email`}
                  value={OUTRO}
                  checked={escolha === OUTRO}
                  onChange={() => setEscolha(OUTRO)}
                  className="h-5 w-5 accent-indigo-600"
                />
                <span className="text-base text-gray-900">{TEXTOS_CONVITE.outroEmail}</span>
              </label>
            )}
            {escolha === OUTRO && (
              <div className="flex flex-col gap-1.5">
                <label htmlFor={idEmail} className="text-base font-medium text-gray-900">
                  {comEmail.length > 0 ? TEXTOS_CONVITE.outroEmail : TEXTOS_CONVITE.campoEmail}
                </label>
                <input
                  id={idEmail}
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  value={outroEmail}
                  onChange={(e) => setOutroEmail(e.target.value)}
                  aria-invalid={erroEmail ? true : undefined}
                  aria-describedby={descritoPor(idEmail, false, !!erroEmail)}
                  className={CLASSE_INPUT}
                  style={ESTILO_INPUT}
                />
                <MensagemErro id={idEmail} erro={erroEmail} />
              </div>
            )}
          </fieldset>

          {aviso && (
            <AvisoInline tom={aviso === AVISO_INDISPONIVEL ? "atencao" : "erro"}>
              {aviso}
            </AvisoInline>
          )}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              className={CLASSE_BOTAO_SECUNDARIO}
              style={ESTILO_BOTAO_SECUNDARIO}
              onClick={() => aoMudar(false)}
            >
              {TEXTOS_CONVITE.cancelar}
            </button>
            <button
              type="submit"
              className={CLASSE_BOTAO_PRIMARIO}
              disabled={enviando}
              aria-busy={enviando || undefined}
            >
              {TEXTOS_CONVITE.criar}
            </button>
          </div>
        </form>
      )}

      {etapa === "sucesso" && criado && (
        <div className="flex flex-col gap-4">
          <p role="status" className="text-base text-gray-900">
            {textoConviteCriado(criado.emailMascarado)}
          </p>
          <BlocoLinkConvite nomeClinica={nomeClinica} link={criado.link} />
          <button
            type="button"
            className={CLASSE_BOTAO_SECUNDARIO}
            style={ESTILO_BOTAO_SECUNDARIO}
            onClick={() => aoMudar(false)}
          >
            {TEXTOS_CONVITE.fechar}
          </button>
        </div>
      )}
    </JanelaAdaptavel>
  );
}
