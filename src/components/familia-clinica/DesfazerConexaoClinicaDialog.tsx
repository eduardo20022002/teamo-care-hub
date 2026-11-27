// T12, lado da clínica. Componente da parte C para a parte B encaixar na ficha
// do paciente (T4), só para a Coordenação (a Recepção não desfaz,
// UX52-T12-03). Motivo obrigatório. A gravação é da parte A
// (`revoke_patient_link` via ServerFn), injetada por `onDesfazer`.
import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import type { ClinicRevokeReason } from "@/lib/familia-clinica/contrato";
import { T } from "@/lib/familia-clinica/textos";
import { Aviso, Botao, COR } from "./ui";

const MOTIVOS: ClinicRevokeReason[] = ["alta", "mudou_de_clinica", "pedido_da_familia", "outro"];

export function DesfazerConexaoClinicaDialog({
  open,
  onOpenChange,
  childName,
  onDesfazer,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  childName: string;
  /** Deve resolver true só quando o servidor confirmou a revogação. */
  onDesfazer: (reason: ClinicRevokeReason) => Promise<boolean>;
}) {
  const [motivo, setMotivo] = useState<ClinicRevokeReason | "">("");
  const [faltaMotivo, setFaltaMotivo] = useState(false);
  const [erro, setErro] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const selectId = useId();
  const erroCampoId = useId();

  useEffect(() => {
    if (open) {
      setMotivo("");
      setFaltaMotivo(false);
      setErro(false);
    }
  }, [open]);

  async function confirmar() {
    if (!motivo) {
      setFaltaMotivo(true);
      document.getElementById(selectId)?.focus();
      return;
    }
    setEnviando(true);
    setErro(false);
    const ok = await onDesfazer(motivo).catch(() => false);
    setEnviando(false);
    if (ok) {
      toast.success(T.clinicaDesfeitaToast);
      onOpenChange(false);
    } else {
      setErro(true);
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={(v) => !enviando && onOpenChange(v)}>
      <AlertDialogContent className="w-[calc(100vw-24px)] max-w-md rounded-2xl">
        <AlertDialogHeader className="text-left">
          <AlertDialogTitle className="text-[19px]" style={{ color: COR.texto }}>
            {T.clinicaDesfazerTitulo(childName)}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-[16px]" style={{ color: COR.texto }}>
            {T.clinicaDesfazerTexto}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="flex flex-col gap-1.5">
          <label
            htmlFor={selectId}
            className="text-[16px] font-semibold"
            style={{ color: COR.texto }}
          >
            {T.clinicaMotivo}
          </label>
          <select
            id={selectId}
            value={motivo}
            required
            aria-invalid={faltaMotivo}
            aria-describedby={faltaMotivo ? erroCampoId : undefined}
            onChange={(e) => {
              setMotivo(e.target.value as ClinicRevokeReason);
              setFaltaMotivo(false);
            }}
            className="min-h-[48px] rounded-xl border bg-white px-3 text-[16px]"
            style={{ borderColor: "#8A9199", color: COR.texto }}
          >
            <option value="">Escolha</option>
            {MOTIVOS.map((m) => (
              <option key={m} value={m}>
                {T.clinicaMotivos[m]}
              </option>
            ))}
          </select>
          {faltaMotivo && (
            <span id={erroCampoId} className="text-[15px]" style={{ color: "#B91C1C" }}>
              {T.clinicaMotivoObrigatorio}
            </span>
          )}
        </div>
        {erro && (
          <Aviso tom="atencao" role="alert">
            {T.erroDesfazer}
          </Aviso>
        )}
        <AlertDialogFooter className="flex flex-col gap-2 sm:flex-col">
          <Botao variante="secundario" onClick={confirmar} disabled={enviando} aria-busy={enviando}>
            {T.desfazerConexao}
          </Botao>
          <Botao onClick={() => onOpenChange(false)} disabled={enviando}>
            {T.voltar}
          </Botao>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
