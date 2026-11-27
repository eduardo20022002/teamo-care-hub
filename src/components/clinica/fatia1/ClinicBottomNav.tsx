import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { CalendarDays, Home, MoreHorizontal, Users } from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { barraInferior, itemAtivo, type ItemMenu, type PapelClinica } from "./papeis";

const ICONES: Partial<Record<ItemMenu["id"], typeof Home>> = {
  hoje: Home,
  agenda: CalendarDays,
  pacientes: Users,
};

/**
 * Barra inferior da clínica no celular (doc 52, T1): até 4 itens, o resto em
 * "Mais". 56 px de altura mais a área segura do aparelho.
 */
export function ClinicBottomNav({
  papel,
  pathname,
  extrasNoMais,
}: {
  papel: PapelClinica | null;
  pathname: string;
  /** Itens fixos do "Mais" que não são rotas (ex.: Sair). */
  extrasNoMais?: React.ReactNode;
}) {
  const [maisAberto, setMaisAberto] = useState(false);
  const { fixos, mais } = barraInferior(papel);
  const maisAtivo = mais.some((i) => itemAtivo(i, pathname));

  return (
    <>
      <nav
        aria-label="Menu da clínica"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-gray-200 bg-white md:hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <ul
          className="grid h-14"
          style={{ gridTemplateColumns: `repeat(${fixos.length + 1}, minmax(0, 1fr))` }}
        >
          {fixos.map((item) => {
            const Icone = ICONES[item.id] ?? Home;
            const ativo = itemAtivo(item, pathname);
            return (
              <li key={item.id} className="flex">
                <Link
                  to={item.to}
                  aria-current={ativo ? "page" : undefined}
                  className={[
                    "flex min-h-11 flex-1 flex-col items-center justify-center gap-0.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-600",
                    ativo ? "text-indigo-700" : "text-gray-700",
                  ].join(" ")}
                >
                  <Icone size={20} aria-hidden="true" />
                  {item.rotulo}
                </Link>
              </li>
            );
          })}
          <li className="flex">
            <button
              type="button"
              onClick={() => setMaisAberto(true)}
              aria-haspopup="dialog"
              aria-expanded={maisAberto}
              aria-current={maisAtivo ? "page" : undefined}
              className={[
                "flex min-h-11 flex-1 flex-col items-center justify-center gap-0.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-indigo-600",
                maisAtivo ? "text-indigo-700" : "text-gray-700",
              ].join(" ")}
            >
              <MoreHorizontal size={20} aria-hidden="true" />
              Mais
            </button>
          </li>
        </ul>
      </nav>

      <Sheet open={maisAberto} onOpenChange={setMaisAberto}>
        <SheetContent side="bottom" className="rounded-t-2xl p-0">
          <SheetHeader className="px-5 pb-2 pt-5 text-left">
            <SheetTitle>Mais opções</SheetTitle>
          </SheetHeader>
          <nav aria-label="Mais opções da clínica" className="flex flex-col p-2 pb-6">
            {mais.map((item) => {
              const ativo = itemAtivo(item, pathname);
              return (
                <Link
                  key={item.id}
                  to={item.to}
                  onClick={() => setMaisAberto(false)}
                  aria-current={ativo ? "page" : undefined}
                  className={[
                    "flex min-h-11 items-center rounded-lg px-4 text-base font-medium",
                    ativo ? "bg-indigo-50 text-indigo-700" : "text-gray-800 hover:bg-gray-50",
                  ].join(" ")}
                >
                  {item.rotulo}
                </Link>
              );
            })}
            {extrasNoMais}
          </nav>
        </SheetContent>
      </Sheet>
    </>
  );
}
