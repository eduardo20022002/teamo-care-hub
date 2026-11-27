// T10 "Sua clínica" no Início da família. Só aparece com vínculo ativo
// (UX-F3-04). Um cartão por criança conectada, na ordem da próxima sessão.
// Fatia 1: sem saldo, guia ou valor (UX52-T10-02, DX-14, A15).
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { toast } from "sonner";
import { Building2, ChevronRight } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import type { FamilyClinicLink, FamilyClinicSession } from "@/lib/familia-clinica/contrato";
import {
  useAcoesSessao,
  useFamiliaClinicaGateway,
  useSessoesClinica,
  useVinculosClinica,
} from "@/lib/familia-clinica/gateway";
import {
  agruparPorVinculo,
  diaCurto,
  diaCurtoMaiusculo,
  horaCurta,
  podeResponder,
  proximasSessoes,
  rotuloLocal,
  sessoesDoProximoDia,
  tituloSessao,
} from "@/lib/familia-clinica/regras";
import { T } from "@/lib/familia-clinica/textos";
import { AcoesSessao, useAvisarFalta } from "@/components/familia-clinica/AcoesSessao";
import { Aviso, Botao, COR, PrototipoSelo } from "@/components/familia-clinica/ui";
import { useQueryClient } from "@tanstack/react-query";

export function ClinicCard() {
  const gw = useFamiliaClinicaGateway();
  const links = useVinculosClinica();
  const sessoes = useSessoesClinica();
  const falta = useAvisarFalta();
  const qc = useQueryClient();

  if (gw.kind === "desligado") return null;
  if (links.isLoading) {
    return (
      <div className="mt-4" aria-busy="true">
        <Skeleton className="h-48 w-full rounded-[20px]" />
      </div>
    );
  }

  const todos = links.data ?? [];
  const ativos = todos.filter((l) => l.status === "ativo");
  const encerradosPelaClinica = todos.filter(
    (l) => l.status === "revogado" && l.revokedBySide === "clinica" && !l.revokeNoticeSeen,
  );

  if (ativos.length === 0 && encerradosPelaClinica.length === 0) return null;

  const agora = new Date();
  const lista = sessoes.data ?? [];
  const grupos = agruparPorVinculo(lista, agora);
  const ordemLinks = [
    ...grupos.map((g) => g[0].linkId),
    ...ativos.map((l) => l.linkId).filter((id) => !grupos.some((g) => g[0].linkId === id)),
  ];

  return (
    <section className="mt-4 flex flex-col gap-3" aria-label="Clínicas que acompanham">
      {gw.kind === "prototipo" && <PrototipoSelo />}

      {encerradosPelaClinica.map((l) => (
        <Aviso
          key={l.linkId}
          role="status"
          acao={
            <Botao
              variante="secundario"
              onClick={async () => {
                await gw.markRevokeNoticeSeen(l.linkId);
                void qc.invalidateQueries({ queryKey: ["familia-clinica", "links"] });
              }}
            >
              {T.entendi}
            </Botao>
          }
        >
          {T.clinicaEncerrou(l.clinicName)}
        </Aviso>
      ))}

      {sessoes.isError && (
        <Aviso
          role="alert"
          tom="atencao"
          acao={
            <Botao variante="secundario" onClick={() => sessoes.refetch()}>
              {T.tentarDeNovo}
            </Botao>
          }
        >
          {T.erroCarregar}
        </Aviso>
      )}

      {ordemLinks.map((linkId) => {
        const link = ativos.find((l) => l.linkId === linkId);
        if (!link) return null;
        return (
          <CartaoVinculo
            key={linkId}
            link={link}
            sessoes={lista.filter((s) => s.linkId === linkId)}
            carregando={sessoes.isLoading}
            erro={sessoes.isError}
            agora={agora}
            onAvisarFalta={falta.abrir}
          />
        );
      })}
      {falta.dialogo}
    </section>
  );
}

function CartaoVinculo({
  link,
  sessoes,
  carregando,
  erro,
  agora,
  onAvisarFalta,
}: {
  link: FamilyClinicLink;
  sessoes: FamilyClinicSession[];
  carregando: boolean;
  erro: boolean;
  agora: Date;
  onAvisarFalta: (s: FamilyClinicSession) => void;
}) {
  const [umaPorUma, setUmaPorUma] = useState(false);
  const { confirmar } = useAcoesSessao();
  const [erroLote, setErroLote] = useState(false);
  const doDia = sessoesDoProximoDia(sessoes, agora);
  const proxima = proximasSessoes(sessoes, agora)[0];
  const pendentesDoDia = doDia.filter(
    (s) => s.familyConfirmation === "pendente" && podeResponder(s, agora),
  );
  const varias = doDia.length > 1;
  const tituloId = `cartao-clinica-${link.linkId}`;

  async function confirmarTodas() {
    setErroLote(false);
    try {
      await confirmar.mutateAsync(pendentesDoDia.map((s) => s.id));
      toast.success(T.confirmadasToast(pendentesDoDia.length, diaCurto(doDia[0].startsAt)));
    } catch {
      setErroLote(true);
    }
  }

  return (
    <article
      aria-labelledby={tituloId}
      className="rounded-[20px] border bg-white p-4"
      style={{ borderColor: "#E0E7FF", boxShadow: "0 2px 10px -6px rgba(79,70,229,0.2)" }}
      data-testid="cartao-clinica"
    >
      <div className="flex items-start gap-3">
        <div
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px]"
          style={{ background: COR.fundoSuave }}
        >
          <Building2 size={22} strokeWidth={1.8} color={COR.primaria} aria-hidden="true" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold" style={{ color: COR.apoio }}>
            {T.cartaoRotulo(link.childName)}
          </p>
          <h2
            id={tituloId}
            className="text-[19px] font-extrabold leading-tight"
            style={{ color: COR.texto }}
          >
            {link.clinicName}
          </h2>
        </div>
      </div>

      <div className="mt-3 flex flex-col gap-3">
        {carregando ? (
          <Skeleton className="h-24 w-full rounded-xl" />
        ) : erro ? null : !proxima ? (
          <p className="text-[16px]" style={{ color: COR.texto }}>
            {T.semSessoes(link.clinicName)}
          </p>
        ) : varias && !umaPorUma ? (
          <>
            <p className="text-[17px] font-semibold" style={{ color: COR.texto }}>
              {T.variasNoDia(
                diaCurtoMaiusculo(doDia[0].startsAt),
                doDia.length,
                doDia
                  .map(
                    (s) =>
                      `${horaCurta(s.startsAt)} ${tituloSessao({ ...s, professionalFirstName: null })}`,
                  )
                  .join(", "),
              )}
            </p>
            {erroLote && (
              <Aviso tom="atencao" role="alert">
                {T.erroConfirmar(link.clinicPhone)}
              </Aviso>
            )}
            {pendentesDoDia.length > 0 ? (
              <Botao
                onClick={confirmarTodas}
                disabled={confirmar.isPending}
                aria-busy={confirmar.isPending}
              >
                {pendentesDoDia.length === doDia.length
                  ? T.confirmarTodas(doDia.length)
                  : T.confirmarTodas(pendentesDoDia.length)}
              </Botao>
            ) : null}
            <Botao variante="secundario" onClick={() => setUmaPorUma(true)}>
              {T.verUmaPorUma}
            </Botao>
          </>
        ) : (
          (umaPorUma ? doDia : [proxima]).map((s) => (
            <div
              key={s.id}
              className="flex flex-col gap-2 border-t pt-3 first:border-t-0 first:pt-0"
              style={{ borderColor: COR.borda }}
            >
              <p className="text-[17px] font-semibold" style={{ color: COR.texto }}>
                {T.proxima(diaCurto(s.startsAt), horaCurta(s.startsAt))}
              </p>
              <p className="text-[16px]" style={{ color: COR.texto }}>
                {tituloSessao(s)} - {rotuloLocal(s.location, s.roomName)}
              </p>
              <AcoesSessao sessao={s} onAvisarFalta={onAvisarFalta} agora={agora} />
            </div>
          ))
        )}

        <Link
          to="/agenda"
          hash="sessoes-da-clinica"
          className="inline-flex min-h-[44px] items-center gap-1 self-start text-[16px] font-semibold"
          style={{ color: COR.primaria }}
        >
          {T.verTodas}
          <ChevronRight size={18} aria-hidden="true" />
        </Link>
      </div>
    </article>
  );
}
