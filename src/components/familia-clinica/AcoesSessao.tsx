// "Confirmar presença", "Não vamos poder ir", "Confirmada" + "Mudar".
// Usado no cartão do Início (T10) e na agenda (T11). Nada fica como confirmado
// sem o servidor responder (UX-F3-06). Status anunciado em aria-live.
import { useState } from "react";
import { toast } from "sonner";
import { CheckCircle2 } from "lucide-react";
import type { FamilyClinicSession, NotifyAbsenceInput } from "@/lib/familia-clinica/contrato";
import { useAcoesSessao } from "@/lib/familia-clinica/gateway";
import { diaCurto, horaCurta, podeResponder } from "@/lib/familia-clinica/regras";
import { T } from "@/lib/familia-clinica/textos";
import { AvisarFaltaDialog } from "./AvisarFaltaDialog";
import { Aviso, Botao, COR, Etiqueta } from "./ui";

function useOnline() {
  return typeof navigator === "undefined" ? true : navigator.onLine !== false;
}

/** Controla o diálogo de falta para uma lista de sessões. */
export function useAvisarFalta() {
  const { avisarFalta } = useAcoesSessao();
  const [sessao, setSessao] = useState<FamilyClinicSession | null>(null);
  const [aberto, setAberto] = useState(false);

  const enviar = async (input: NotifyAbsenceInput) => {
    try {
      await avisarFalta.mutateAsync(input);
      toast.success(T.avisadoToast);
      setAberto(false);
      return true;
    } catch {
      return false;
    }
  };

  const dialogo = (
    <AvisarFaltaDialog
      sessao={sessao}
      open={aberto}
      onOpenChange={setAberto}
      onEnviar={enviar}
      enviando={avisarFalta.isPending}
    />
  );
  return {
    abrir: (s: FamilyClinicSession) => {
      setSessao(s);
      setAberto(true);
    },
    dialogo,
  };
}

export function AcoesSessao({
  sessao,
  onAvisarFalta,
  agora = new Date(),
}: {
  sessao: FamilyClinicSession;
  onAvisarFalta: (s: FamilyClinicSession) => void;
  agora?: Date;
  /** Mantido por compatibilidade: o layout agora é sempre lado a lado. */
  compacto?: boolean;
}) {
  const { confirmar, desfazerConfirmacao } = useAcoesSessao();
  const [erro, setErro] = useState(false);
  const [anuncio, setAnuncio] = useState("");
  const online = useOnline();

  if (!podeResponder(sessao, agora)) return null;

  const dia = diaCurto(sessao.startsAt);
  const hora = horaCurta(sessao.startsAt);
  const ocupado = confirmar.isPending || desfazerConfirmacao.isPending;

  async function aoConfirmar() {
    setErro(false);
    try {
      await confirmar.mutateAsync([sessao.id]);
      const msg = T.confirmadaToast(dia, hora);
      setAnuncio(msg);
      toast.success(msg);
    } catch {
      setErro(true);
    }
  }

  async function aoMudar() {
    setErro(false);
    try {
      await desfazerConfirmacao.mutateAsync(sessao.id);
      setAnuncio("");
    } catch {
      setErro(true);
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <span className="sr-only" aria-live="polite">
        {anuncio}
      </span>
      {erro && (
        <Aviso tom="atencao" role="alert">
          {T.erroConfirmar(sessao.clinicPhone)}
        </Aviso>
      )}
      {!online && (
        <p className="text-[15px]" style={{ color: COR.alertaTexto }}>
          {T.semInternet(sessao.clinicPhone)}
        </p>
      )}
      {sessao.familyConfirmation === "pendente" ? (
        // Design R4: os dois lado a lado, metade da largura cada (padrão T1).
        <div className="grid grid-cols-2 gap-2" data-testid="acoes-lado-a-lado">
          <Botao
            onClick={aoConfirmar}
            disabled={ocupado || !online}
            aria-busy={confirmar.isPending}
            className="px-2 text-[15px] leading-tight"
          >
            {T.confirmarPresenca}
          </Botao>
          <Botao
            variante="secundario"
            onClick={() => onAvisarFalta(sessao)}
            disabled={ocupado || !online}
            className="px-2 text-[15px] leading-tight"
          >
            {T.naoVamos}
          </Botao>
        </div>
      ) : (
        <div className="flex min-h-[48px] flex-wrap items-center gap-2">
          {sessao.familyConfirmation === "confirmada" ? (
            <Etiqueta tom="ok">
              <CheckCircle2 size={16} aria-hidden="true" className="mr-1" />
              {T.confirmada}
            </Etiqueta>
          ) : (
            <Etiqueta tom="neutro">{T.avisouNaoVai}</Etiqueta>
          )}
          <Botao
            variante="link"
            onClick={aoMudar}
            disabled={ocupado || !online}
            aria-label={`${T.mudar}: ${dia}, ${hora}`}
          >
            {T.mudar}
          </Botao>
        </div>
      )}
    </div>
  );
}
