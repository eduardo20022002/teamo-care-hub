// T5. Convite à família (lado da clínica). Cria o convite para um responsável
// legal com e-mail (createLinkInviteServer) e mostra o link para copiar, a
// validade e o texto sugerido para o WhatsApp (sem nome da criança).

import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import { Copy } from "lucide-react";
import type { ConviteFamilia, Responsavel } from "./pacientes-contrato";
import { usePacientesGateway } from "./pacientes-gateway";
import {
  TEXTOS_CONVITE,
  TEXTOS_FAMILIA,
  mascararEmail,
  textoConviteAtivo,
  textoConviteCriado,
  textoValidadeConvite,
  textoWhatsApp,
  tituloConvite,
} from "./pacientes";
import {
  AvisoInline,
  CLASSE_BOTAO_PRIMARIO,
  CLASSE_BOTAO_SECUNDARIO,
  CLASSE_INPUT,
  ESTILO_BOTAO_SECUNDARIO,
  ESTILO_INPUT,
  JanelaAdaptavel,
} from "./pacientes-ui";

/** Copia o texto; devolve false se o navegador não deixar. */
export async function copiarTexto(texto: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(texto);
    return true;
  } catch {
    return false;
  }
}

/** Só o responsável legal com e-mail recebe convite (S4/S5). */
export function responsaveisConvidaveis(responsaveis: Responsavel[] | undefined): Responsavel[] {
  return (responsaveis ?? []).filter((r) => r.responsavelLegal && !!r.email?.trim());
}

/** Link em campo somente leitura, "Copiar link", validade e mensagem sugerida. */
export function BlocoLinkConvite({
  nomeClinica,
  link,
  expiraEm,
}: {
  nomeClinica: string;
  link: string;
  expiraEm?: string;
}) {
  const idLink = useId();
  const texto = textoWhatsApp(nomeClinica, link);
  const validade = expiraEm ? textoValidadeConvite(expiraEm) : "";
  const [aviso, setAviso] = useState("");

  async function copiar(conteudo: string) {
    if (await copiarTexto(conteudo)) {
      toast.success(TEXTOS_CONVITE.linkCopiado, { duration: 5000 });
      setAviso(TEXTOS_CONVITE.linkCopiado);
    } else {
      setAviso(TEXTOS_CONVITE.naoCopiou);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={idLink} className="text-base font-medium text-gray-900">
          {TEXTOS_CONVITE.link}
        </label>
        <input
          id={idLink}
          type="text"
          readOnly
          value={link}
          onFocus={(e) => e.currentTarget.select()}
          aria-describedby={validade ? `${idLink}-validade` : undefined}
          className={CLASSE_INPUT}
          style={ESTILO_INPUT}
        />
        {validade && (
          <p id={`${idLink}-validade`} className="text-sm text-gray-700">
            {validade}
          </p>
        )}
      </div>
      <button type="button" className={CLASSE_BOTAO_PRIMARIO} onClick={() => void copiar(link)}>
        <Copy size={18} aria-hidden="true" />
        {TEXTOS_CONVITE.copiarLink}
      </button>
      <div className="flex flex-col gap-1.5">
        <p className="text-base font-medium text-gray-900">{TEXTOS_CONVITE.mensagemSugerida}</p>
        <p
          className="select-all break-words rounded-lg px-3 py-3 text-base text-gray-900"
          style={{ background: "#F8F9FA", border: "1px solid #DEE2E6" }}
        >
          {texto}
        </p>
        <button
          type="button"
          className={CLASSE_BOTAO_SECUNDARIO}
          style={ESTILO_BOTAO_SECUNDARIO}
          onClick={() => void copiar(texto)}
        >
          <Copy size={18} aria-hidden="true" />
          {TEXTOS_CONVITE.copiarMensagem}
        </button>
      </div>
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
  const elegiveis = responsaveisConvidaveis(responsaveis);

  const [etapa, setEtapa] = useState<Etapa>("formulario");
  const [ativo, setAtivo] = useState<ConviteFamilia | null>(null);
  const [escolha, setEscolha] = useState<string>("");
  const [aviso, setAviso] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [criado, setCriado] = useState<{
    link: string;
    emailMascarado: string;
    expiraEm: string;
  } | null>(null);

  // Ao abrir, recomeça do estado certo.
  useEffect(() => {
    if (!aberto) return;
    setAtivo(conviteAtivo ?? null);
    setEtapa(conviteAtivo ? "ativo" : "formulario");
    setEscolha(elegiveis[0]?.id ?? "");
    setAviso(null);
    setCriado(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aberto]);

  async function criar() {
    setAviso(null);
    const guardiao = elegiveis.find((r) => r.id === escolha);
    if (!guardiao) {
      setAviso(TEXTOS_CONVITE.semLegalComEmail);
      return;
    }
    setEnviando(true);
    try {
      const res = await gateway.criarConvite({ clinicId, pacienteId, guardianId: guardiao.id });
      if (res.ok) {
        setCriado({ link: res.link, emailMascarado: res.emailMascarado, expiraEm: res.expiraEm });
        setEtapa("sucesso");
        aoCriar({
          emailMascarado: res.emailMascarado,
          expiraEm: res.expiraEm,
          criadoEm: new Date().toISOString(),
          link: res.link,
        });
        return;
      }
      setAviso(res.mensagem ?? TEXTOS_CONVITE.erro);
    } catch {
      setAviso(TEXTOS_CONVITE.erro);
    } finally {
      setEnviando(false);
    }
  }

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
            <BlocoLinkConvite
              nomeClinica={nomeClinica}
              link={ativo.link}
              expiraEm={ativo.expiraEm}
            />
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
            void criar();
          }}
          noValidate
        >
          {elegiveis.length === 0 ? (
            <AvisoInline>{TEXTOS_CONVITE.semLegalComEmail}</AvisoInline>
          ) : (
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1 text-base font-medium text-gray-900">
                {TEXTOS_CONVITE.campoResponsavel}
              </legend>
              {elegiveis.map((r) => (
                <label
                  key={r.id}
                  className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg px-3 py-2"
                  style={{ border: "1px solid #DEE2E6" }}
                >
                  <input
                    type="radio"
                    name={`${base}-responsavel`}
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
            </fieldset>
          )}

          {aviso && <AvisoInline tom="erro">{aviso}</AvisoInline>}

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
              disabled={enviando || elegiveis.length === 0}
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
          <BlocoLinkConvite
            nomeClinica={nomeClinica}
            link={criado.link}
            expiraEm={criado.expiraEm}
          />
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
