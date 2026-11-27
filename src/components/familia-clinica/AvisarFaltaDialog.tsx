// T11 / F3.3 "Não vamos poder ir". A regra de aviso mínimo da clínica aparece
// ANTES de enviar: no formulário (sempre) e num passo de confirmação quando o
// aviso chega em cima da hora (UX52-T11-01).
import { useEffect, useId, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type {
  FamilyAbsenceReason,
  FamilyClinicSession,
  NotifyAbsenceInput,
} from "@/lib/familia-clinica/contrato";
import {
  avaliarAvisoMinimo,
  diaCurto,
  horaCurta,
  LIMITE_RECADO,
} from "@/lib/familia-clinica/regras";
import { T } from "@/lib/familia-clinica/textos";
import { Aviso, Botao, COR } from "./ui";

const MOTIVOS: FamilyAbsenceReason[] = ["crianca_doente", "imprevisto", "outro"];

export function AvisarFaltaDialog({
  sessao,
  open,
  onOpenChange,
  onEnviar,
  enviando,
  agora = () => new Date(),
}: {
  sessao: FamilyClinicSession | null;
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onEnviar: (input: NotifyAbsenceInput) => Promise<boolean>;
  enviando: boolean;
  agora?: () => Date;
}) {
  const [motivo, setMotivo] = useState<FamilyAbsenceReason | null>(null);
  const [recado, setRecado] = useState("");
  const [passo, setPasso] = useState<"form" | "regra">("form");
  const [erro, setErro] = useState(false);
  const recadoId = useId();
  const contadorId = useId();
  const erroRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) {
      setMotivo(null);
      setRecado("");
      setPasso("form");
      setErro(false);
    }
  }, [open, sessao?.id]);

  useEffect(() => {
    if (erro) erroRef.current?.focus();
  }, [erro]);

  if (!sessao) return null;
  const regra = avaliarAvisoMinimo(sessao, agora());
  const dia = diaCurto(sessao.startsAt);
  const hora = horaCurta(sessao.startsAt);

  async function enviar(confirmouRegra: boolean) {
    setErro(false);
    const ok = await onEnviar({
      sessionId: sessao!.id,
      reason: motivo,
      note: recado.trim() ? recado.trim().slice(0, LIMITE_RECADO) : null,
      acknowledgedLateNotice: confirmouRegra,
    });
    if (!ok) setErro(true);
  }

  function aoTocarAvisar() {
    if (regra.emCimaDaHora && passo === "form") {
      setPasso("regra");
      return;
    }
    void enviar(regra.emCimaDaHora);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] w-[calc(100vw-24px)] max-w-md overflow-y-auto rounded-2xl p-5">
        <DialogHeader className="text-left">
          <DialogTitle className="text-[19px] font-bold" style={{ color: COR.texto }}>
            {passo === "regra" ? T.regraAvisoTitulo : T.avisarTitulo(sessao.clinicName)}
          </DialogTitle>
          <DialogDescription className="text-[16px] leading-snug" style={{ color: COR.texto }}>
            {T.avisarTexto(sessao.childName, dia, hora)}
          </DialogDescription>
        </DialogHeader>

        {erro && (
          <div ref={erroRef} tabIndex={-1} className="outline-none">
            <Aviso tom="atencao" role="alert">
              {T.erroAvisar(sessao.clinicPhone)}
            </Aviso>
          </div>
        )}

        {passo === "form" ? (
          <div className="flex flex-col gap-4">
            {sessao.minNoticeHours > 0 && (
              <p
                className="text-[15px] leading-snug"
                style={{ color: COR.apoio }}
                data-testid="regra-aviso-resumo"
              >
                {T.regraAvisoNoPrazo(sessao.clinicName, sessao.minNoticeHours)}
              </p>
            )}
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-2 text-[16px] font-semibold" style={{ color: COR.texto }}>
                {T.motivoLegenda}
              </legend>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={T.motivoLegenda}>
                {MOTIVOS.map((m) => {
                  const ativo = motivo === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      role="radio"
                      aria-checked={ativo}
                      onClick={() => setMotivo(ativo ? null : m)}
                      className="min-h-[44px] rounded-full border px-4 text-[16px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5]"
                      style={
                        ativo
                          ? { background: COR.primaria, color: "#fff", borderColor: COR.primaria }
                          : { background: "#fff", color: COR.texto, borderColor: "#8A9199" }
                      }
                    >
                      {T.motivos[m]}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor={recadoId}
                className="text-[16px] font-semibold"
                style={{ color: COR.texto }}
              >
                {T.recadoRotulo}
              </label>
              <textarea
                id={recadoId}
                value={recado}
                maxLength={LIMITE_RECADO}
                onChange={(e) => setRecado(e.target.value)}
                aria-describedby={contadorId}
                rows={3}
                className="w-full rounded-xl border px-3 py-2 text-[16px] outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5]"
                style={{ borderColor: "#8A9199", color: COR.texto }}
              />
              <span id={contadorId} className="text-[14px]" style={{ color: COR.apoio }}>
                {T.recadoContador(recado.length, LIMITE_RECADO)}
              </span>
            </div>
          </div>
        ) : (
          <div data-testid="regra-aviso-minimo">
            <Aviso tom="atencao">
              <span className="flex gap-2">
                <AlertTriangle size={20} aria-hidden="true" className="mt-0.5 shrink-0" />
                <span>{T.regraAviso(sessao.clinicName, regra.minNoticeHours)}</span>
              </span>
            </Aviso>
          </div>
        )}

        <div className="mt-2 flex flex-col gap-2">
          <Botao onClick={aoTocarAvisar} disabled={enviando} aria-busy={enviando}>
            {T.avisarClinica}
          </Botao>
          <Botao
            variante="secundario"
            onClick={() => (passo === "regra" ? setPasso("form") : onOpenChange(false))}
            disabled={enviando}
          >
            {T.voltar}
          </Botao>
        </div>
      </DialogContent>
    </Dialog>
  );
}
