// Peças visuais comuns das telas da família (fatia 1). Mantém a identidade
// atual: índigo #4F46E5, cartão branco com borda #EEF0F4, raio 16-20 px, Inter.
// Contraste (doc 52 §2.3): texto de apoio #5C636A; nada de #9CA3AF em texto.
import type { ButtonHTMLAttributes, ReactNode } from "react";
import { FlaskConical, Heart } from "lucide-react";
import { cn } from "@/lib/utils";
import { T } from "@/lib/familia-clinica/textos";

export const COR = {
  primaria: "#4F46E5",
  texto: "#0F172A",
  apoio: "#5C636A",
  /** Texto de apoio fora do cartão, sobre o fundo #F6F7FB (Design R4: mais escuro). */
  apoioFora: "#474E55",
  borda: "#EEF0F4",
  fundoSuave: "#EEF1FF",
  alertaTexto: "#B45309",
  alertaFundo: "#FFFBEB",
  alertaBorda: "#FCD34D",
  sucessoTexto: "#15803D",
  sucessoFundo: "#F0FDF4",
} as const;

export function PrototipoSelo({ className }: { className?: string }) {
  return (
    <p
      className={cn(
        "flex items-center gap-2 rounded-xl px-3 py-2 text-[14px] font-semibold",
        className,
      )}
      style={{
        background: COR.alertaFundo,
        color: COR.alertaTexto,
        border: `1px solid ${COR.alertaBorda}`,
      }}
      data-testid="prototipo-selo"
    >
      <FlaskConical size={16} aria-hidden="true" />
      {T.prototipoSelo}
    </p>
  );
}

type Variante = "primario" | "secundario" | "link";

export function Botao({
  variante = "primario",
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variante?: Variante; children: ReactNode }) {
  const base =
    "inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl px-4 text-[16px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5] focus-visible:ring-offset-2 disabled:cursor-not-allowed";
  const estilos: Record<Variante, string> = {
    primario:
      "bg-[#4F46E5] text-white hover:bg-[#4338CA] disabled:bg-[#C7D2FE] disabled:text-[#3730A3]",
    secundario:
      "border border-[#4F46E5] bg-white text-[#4F46E5] hover:bg-[#EEF1FF] disabled:opacity-60",
    link: "min-h-[44px] w-auto px-2 text-[#4F46E5] underline-offset-4 hover:underline",
  };
  return (
    <button type="button" className={cn(base, estilos[variante], className)} {...props}>
      {children}
    </button>
  );
}

export function Aviso({
  tom = "info",
  children,
  acao,
  role,
}: {
  tom?: "info" | "atencao";
  children: ReactNode;
  acao?: ReactNode;
  role?: "alert" | "status";
}) {
  const s =
    tom === "atencao"
      ? {
          background: COR.alertaFundo,
          color: COR.alertaTexto,
          border: `1px solid ${COR.alertaBorda}`,
        }
      : { background: COR.fundoSuave, color: "#312E81", border: "1px solid #C7D2FE" };
  return (
    <div
      role={role}
      className="flex flex-col gap-3 rounded-xl px-4 py-3 text-[15px] leading-snug"
      style={s}
    >
      <div>{children}</div>
      {acao}
    </div>
  );
}

export function Etiqueta({
  children,
  tom = "clinica",
}: {
  children: ReactNode;
  tom?: "clinica" | "ok" | "neutro";
}) {
  const s =
    tom === "ok"
      ? { background: COR.sucessoFundo, color: COR.sucessoTexto, border: "1px solid #BBF7D0" }
      : tom === "neutro"
        ? { background: "#F3F4F6", color: "#374151", border: "1px solid #E5E7EB" }
        : { background: COR.fundoSuave, color: "#3730A3", border: "1px solid #C7D2FE" };
  return (
    <span
      className="inline-flex items-center rounded-full px-2.5 py-0.5 text-[14px] font-semibold"
      style={s}
    >
      {children}
    </span>
  );
}

/** Casca das páginas públicas da família (convite, protótipo). */
export function ConviteFamiliaCasca({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen" style={{ background: "#F6F7FB" }}>
      <header
        className="flex h-14 items-center gap-2 px-4"
        style={{ background: "linear-gradient(to right, #4F46E5, #7C3AED, #EC4899)" }}
      >
        <Heart size={20} color="white" aria-hidden="true" />
        <span className="text-base font-bold text-white">TEAmo</span>
      </header>
      <main>{children}</main>
    </div>
  );
}
