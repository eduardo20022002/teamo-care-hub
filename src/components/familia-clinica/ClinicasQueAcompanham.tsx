// T12, lado da família: a clínica listada em "Quem acompanha"
// (/compartilhamentos), com "O que a clínica vê" e "Desfazer conexão".
// Desfazer em até 3 toques; nunca mostra como desfeita sem ter sido.
import { useId, useState } from "react";
import { toast } from "sonner";
import { Building2, ChevronDown } from "lucide-react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Skeleton } from "@/components/ui/skeleton";
import type { FamilyClinicLink } from "@/lib/familia-clinica/contrato";
import {
  useDesfazerVinculoFamilia,
  useFamiliaClinicaGateway,
  useVinculosClinica,
} from "@/lib/familia-clinica/gateway";
import { dataCurta } from "@/lib/familia-clinica/regras";
import { T } from "@/lib/familia-clinica/textos";
import { Aviso, Botao, COR, PrototipoSelo } from "./ui";

export function ClinicasQueAcompanham() {
  const gw = useFamiliaClinicaGateway();
  const links = useVinculosClinica();
  if (gw.kind === "desligado") return null;

  const ativos = (links.data ?? []).filter((l) => l.status === "ativo");

  return (
    <section
      className="mb-6"
      aria-labelledby="titulo-clinicas-acompanham"
      data-testid="clinicas-acompanham"
    >
      {gw.kind === "prototipo" && <PrototipoSelo className="mb-3" />}
      <h2
        id="titulo-clinicas-acompanham"
        className="text-[18px] font-bold"
        style={{ color: COR.texto }}
      >
        {T.quemAcompanhaTitulo}
      </h2>
      <p className="mb-3 text-[15px]" style={{ color: COR.apoioFora }}>
        {T.quemAcompanhaApoio}
      </p>
      {links.isLoading ? (
        <Skeleton className="h-24 w-full rounded-2xl" />
      ) : links.isError ? (
        <Aviso
          tom="atencao"
          role="alert"
          acao={
            <Botao variante="secundario" onClick={() => links.refetch()}>
              {T.tentarDeNovo}
            </Botao>
          }
        >
          {T.erroCarregar}
        </Aviso>
      ) : ativos.length === 0 ? (
        <p
          className="rounded-2xl border bg-white p-4 text-[16px]"
          style={{ borderColor: COR.borda, color: COR.texto }}
        >
          {T.nenhumaClinica}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {ativos.map((l) => (
            <ItemClinica key={l.linkId} link={l} />
          ))}
        </ul>
      )}
    </section>
  );
}

function ItemClinica({ link }: { link: FamilyClinicLink }) {
  const [aberto, setAberto] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [erro, setErro] = useState(false);
  const desfazer = useDesfazerVinculoFamilia();
  const painelId = useId();

  async function aoDesfazer() {
    setErro(false);
    try {
      await desfazer.mutateAsync(link.linkId);
      setConfirmando(false);
      toast.success(T.desfeitaToast(link.clinicName));
    } catch {
      setErro(true);
    }
  }

  return (
    <li
      className="rounded-2xl border bg-white p-4"
      style={{ borderColor: COR.borda }}
      data-testid="item-clinica"
    >
      <div className="flex items-start gap-3">
        <div
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px]"
          style={{ background: COR.fundoSuave }}
        >
          <Building2 size={22} color={COR.primaria} aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[17px] font-bold" style={{ color: COR.texto }}>
            {T.conectadaDesde(link.clinicName, dataCurta(link.linkedAt))}
          </p>
          <p className="text-[15px]" style={{ color: COR.apoio }}>
            {T.deCrianca(link.childName)}
          </p>
        </div>
      </div>

      <button
        type="button"
        aria-expanded={aberto}
        aria-controls={painelId}
        onClick={() => setAberto((v) => !v)}
        className="mt-2 inline-flex min-h-[44px] items-center gap-1 text-[16px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5]"
        style={{ color: COR.primaria }}
      >
        {T.oQueClinicaVe}
        <ChevronDown size={18} aria-hidden="true" className={aberto ? "rotate-180" : ""} />
      </button>
      {aberto && (
        <div
          id={painelId}
          className="mb-2 flex flex-col gap-2 text-[15px]"
          style={{ color: COR.texto }}
        >
          <p className="font-semibold">{T.blocoVe}</p>
          <ul className="list-disc pl-5">
            {T.blocoVeItens.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
          <p className="font-semibold">{T.blocoNaoVe}</p>
          <ul className="list-disc pl-5">
            {T.blocoNaoVeItens.map((i) => (
              <li key={i}>{i}</li>
            ))}
          </ul>
        </div>
      )}

      <Botao variante="secundario" className="mt-2" onClick={() => setConfirmando(true)}>
        {T.desfazerConexao}
      </Botao>

      <AlertDialog
        open={confirmando}
        onOpenChange={(v) => !desfazer.isPending && setConfirmando(v)}
      >
        <AlertDialogContent className="w-[calc(100vw-24px)] max-w-md rounded-2xl">
          <AlertDialogHeader className="text-left">
            <AlertDialogTitle className="text-[19px]" style={{ color: COR.texto }}>
              {T.desfazerTitulo(link.clinicName)}
            </AlertDialogTitle>
            <AlertDialogDescription
              className="text-[16px] leading-snug"
              style={{ color: COR.texto }}
            >
              {T.desfazerTexto(link.childName)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {erro && (
            <Aviso tom="atencao" role="alert">
              {T.erroDesfazer}
            </Aviso>
          )}
          <AlertDialogFooter className="flex flex-col gap-2 sm:flex-col">
            {/* Secundário com contorno, não vermelho (doc 52 T12). */}
            <Botao
              variante="secundario"
              onClick={aoDesfazer}
              disabled={desfazer.isPending}
              aria-busy={desfazer.isPending}
            >
              {T.desfazerConexao}
            </Botao>
            <Botao onClick={() => setConfirmando(false)} disabled={desfazer.isPending}>
              {T.manter}
            </Botao>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}
