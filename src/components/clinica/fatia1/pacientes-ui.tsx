// Peças visuais compartilhadas pelas telas de Pacientes (T2-T5, T12).
// Regras do doc 52, 2.3 e 2.4: rótulo visível, erro abaixo do campo ligado por
// aria-describedby, alvo de 44 px, texto de 16 px (nada abaixo de 14 px) e
// contorno de campo #8A9199.

import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";

export const ESTILO_CARTAO: CSSProperties = { border: "0.5px solid #E5E7EB" };
export const CLASSE_CARTAO = "rounded-xl bg-white";

export const CLASSE_INPUT =
  "block h-11 w-full rounded-lg border bg-white px-3 text-base text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-1 aria-[invalid=true]:border-red-700";
export const ESTILO_INPUT: CSSProperties = { borderColor: "#8A9199" };

export const CLASSE_BOTAO_PRIMARIO =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-indigo-600 px-5 text-base font-semibold text-white hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60";
export const CLASSE_BOTAO_SECUNDARIO =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-white px-5 text-base font-semibold text-indigo-700 hover:bg-indigo-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60";
export const ESTILO_BOTAO_SECUNDARIO: CSSProperties = { border: "1px solid #8A9199" };

/** Texto de apoio fora de cartão branco (doc 52, 2.3). */
export const COR_APOIO_FORA_DO_CARTAO = "#5C636A";

export function idErro(id: string) {
  return `${id}-erro`;
}
export function idAjuda(id: string) {
  return `${id}-ajuda`;
}

/** aria-describedby com ajuda e erro, só os que existem. */
export function descritoPor(id: string, temAjuda: boolean, temErro: boolean): string | undefined {
  const ids = [temAjuda ? idAjuda(id) : null, temErro ? idErro(id) : null].filter(Boolean);
  return ids.length ? ids.join(" ") : undefined;
}

export function MensagemErro({ id, erro }: { id: string; erro?: string }) {
  if (!erro) return null;
  return (
    <p id={idErro(id)} className="text-sm font-medium text-red-700">
      {erro}
    </p>
  );
}

/** Campo com rótulo visível, ajuda e erro. O filho recebe id e aria-*. */
export function Campo({
  id,
  rotulo,
  obrigatorio,
  ajuda,
  erro,
  children,
}: {
  id: string;
  rotulo: string;
  obrigatorio?: boolean;
  ajuda?: string;
  erro?: string;
  children: (aria: {
    id: string;
    "aria-describedby"?: string;
    "aria-invalid"?: boolean;
    "aria-required"?: boolean;
  }) => ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-base font-medium text-gray-900">
        {rotulo}
        {obrigatorio && (
          <span className="ml-1 text-sm font-normal text-gray-700">(obrigatório)</span>
        )}
      </label>
      {ajuda && (
        <p id={idAjuda(id)} className="text-sm text-gray-700">
          {ajuda}
        </p>
      )}
      {children({
        id,
        "aria-describedby": descritoPor(id, !!ajuda, !!erro),
        "aria-invalid": erro ? true : undefined,
        "aria-required": obrigatorio || undefined,
      })}
      <MensagemErro id={id} erro={erro} />
    </div>
  );
}

/** Aviso dentro da tela (indisponível, erro ao salvar). Nunca só cor. */
export function AvisoInline({
  children,
  tom = "atencao",
  id,
}: {
  children: ReactNode;
  tom?: "atencao" | "erro";
  id?: string;
}) {
  const estilo: CSSProperties =
    tom === "erro"
      ? { background: "#FEF2F2", border: "1px solid #FECACA", color: "#991B1B" }
      : { background: "#FFFBEB", border: "1px solid #FDE68A", color: "#92400E" };
  return (
    <div
      id={id}
      role={tom === "erro" ? "alert" : "status"}
      tabIndex={-1}
      className="rounded-xl px-4 py-3 text-base"
      style={estilo}
    >
      {children}
    </div>
  );
}

/** Formulário curto: Dialog no desktop, Drawer no celular (doc 52, 2.1). */
export function JanelaAdaptavel({
  aberta,
  aoMudar,
  titulo,
  descricao,
  children,
}: {
  aberta: boolean;
  aoMudar: (aberta: boolean) => void;
  titulo: string;
  descricao?: string;
  children: ReactNode;
}) {
  const celular = useIsMobile();
  if (celular) {
    return (
      <Drawer open={aberta} onOpenChange={aoMudar}>
        <DrawerContent className="max-h-[90dvh]">
          <DrawerHeader className="text-left">
            <DrawerTitle className="text-lg font-bold text-gray-900">{titulo}</DrawerTitle>
            {descricao && (
              <DrawerDescription className="text-base text-gray-700">{descricao}</DrawerDescription>
            )}
          </DrawerHeader>
          <div className="overflow-y-auto px-4 pb-4">{children}</div>
        </DrawerContent>
      </Drawer>
    );
  }
  return (
    <Dialog open={aberta} onOpenChange={aoMudar}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-lg font-bold leading-snug text-gray-900">
            {titulo}
          </DialogTitle>
          {descricao && (
            <DialogDescription className="text-base text-gray-700">{descricao}</DialogDescription>
          )}
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

/** Esqueleto por até 10 s; depois, o aviso "Está demorando" (doc 52, 2.2). */
export function Carregando({
  rotulo,
  linhas = 4,
  onTentar,
}: {
  rotulo: string;
  linhas?: number;
  onTentar: () => void;
}) {
  const [demorando, setDemorando] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setDemorando(true), 10_000);
    return () => clearTimeout(t);
  }, []);
  if (demorando) {
    return (
      <div
        role="status"
        className="flex flex-col gap-3 rounded-xl px-4 py-4"
        style={{ background: "#FFFBEB", border: "1px solid #FDE68A" }}
      >
        <p className="text-base" style={{ color: "#92400E" }}>
          Está demorando mais que o normal. Sua internet pode estar fraca.
        </p>
        <button
          type="button"
          onClick={onTentar}
          className={CLASSE_BOTAO_SECUNDARIO + " w-fit"}
          style={ESTILO_BOTAO_SECUNDARIO}
        >
          Tentar de novo
        </button>
      </div>
    );
  }
  return (
    <div aria-busy="true" aria-label={rotulo} className="flex flex-col gap-2">
      {Array.from({ length: linhas }, (_, i) => (
        <Skeleton key={i} className="h-16 w-full rounded-xl" />
      ))}
    </div>
  );
}
