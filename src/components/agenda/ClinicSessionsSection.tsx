// T11: sessões da clínica na /agenda da família, com etiqueta da clínica,
// local pelo nome, status pelo glossário (doc 52 §2.5) e as duas ações.
// Só leitura (a família não edita a sessão). Filtro "Só da clínica".
import { useEffect } from "react";
import { Building2, Check } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import {
  useFamiliaClinicaGateway,
  useSessoesClinica,
  useVinculosClinica,
} from "@/lib/familia-clinica/gateway";
import {
  diaCurtoMaiusculo,
  diaLocal,
  horaCurta,
  rotuloLocal,
  sessaoCancelada,
  STATUS_FAMILIA,
  tituloSessao,
} from "@/lib/familia-clinica/regras";
import { T } from "@/lib/familia-clinica/textos";
import type { FamilyClinicSession } from "@/lib/familia-clinica/contrato";
import { AcoesSessao, useAvisarFalta } from "@/components/familia-clinica/AcoesSessao";
import { Aviso, Botao, COR, Etiqueta, PrototipoSelo } from "@/components/familia-clinica/ui";

export function ClinicSessionsSection({
  soDaClinica,
  onSoDaClinicaChange,
}: {
  soDaClinica: boolean;
  onSoDaClinicaChange: (v: boolean) => void;
}) {
  const gw = useFamiliaClinicaGateway();
  const links = useVinculosClinica();
  const sessoes = useSessoesClinica();
  const falta = useAvisarFalta();
  const temVinculo = (links.data ?? []).some((l) => l.status === "ativo");

  // Vínculo desfeito: o filtro volta a mostrar tudo.
  useEffect(() => {
    if (!temVinculo && soDaClinica) onSoDaClinicaChange(false);
  }, [temVinculo, soDaClinica, onSoDaClinicaChange]);

  if (gw.kind === "desligado" || links.isLoading || !temVinculo) return null;

  const agora = new Date();
  const hojeLocal = diaLocal(agora.toISOString());
  const lista = (sessoes.data ?? [])
    .filter((s) => diaLocal(s.startsAt) >= hojeLocal || s.status !== "agendada")
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const futuras = lista.filter((s) => diaLocal(s.startsAt) >= hojeLocal);
  const porDia = new Map<string, FamilyClinicSession[]>();
  for (const s of futuras) {
    const d = diaLocal(s.startsAt);
    porDia.set(d, [...(porDia.get(d) ?? []), s]);
  }

  return (
    <section
      id="sessoes-da-clinica"
      className="mt-5 scroll-mt-20"
      aria-labelledby="titulo-sessoes-clinica"
    >
      {gw.kind === "prototipo" && <PrototipoSelo className="mb-3" />}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2
          id="titulo-sessoes-clinica"
          className="flex items-center gap-2 text-[18px] font-bold"
          style={{ color: COR.texto }}
        >
          <Building2 size={20} color={COR.primaria} aria-hidden="true" />
          {T.sessoesDaClinica}
        </h2>
        <button
          type="button"
          role="switch"
          aria-checked={soDaClinica}
          onClick={() => onSoDaClinicaChange(!soDaClinica)}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-full border px-4 text-[15px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4F46E5]"
          style={
            soDaClinica
              ? { background: COR.primaria, color: "#fff", borderColor: COR.primaria }
              : { background: "#fff", color: COR.texto, borderColor: "#8A9199" }
          }
        >
          {soDaClinica && <Check size={18} aria-hidden="true" />}
          {soDaClinica ? T.soDaClinicaLigado : T.soDaClinica}
        </button>
      </div>

      {sessoes.isLoading ? (
        <div aria-busy="true">
          <Skeleton className="h-28 w-full rounded-2xl" />
        </div>
      ) : sessoes.isError ? (
        <Aviso
          tom="atencao"
          role="alert"
          acao={
            <Botao variante="secundario" onClick={() => sessoes.refetch()}>
              {T.tentarDeNovo}
            </Botao>
          }
        >
          {T.erroCarregar}
        </Aviso>
      ) : futuras.length === 0 ? (
        <p
          className="rounded-2xl border bg-white p-4 text-[16px]"
          style={{ borderColor: COR.borda, color: COR.texto }}
        >
          {T.semSessoes(
            (links.data ?? []).find((l) => l.status === "ativo")?.clinicName ?? "clínica",
          )}
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          {[...porDia.entries()].map(([dia, itens]) => (
            <div key={dia}>
              <h3 className="mb-2 text-[16px] font-bold" style={{ color: COR.apoioFora }}>
                {diaCurtoMaiusculo(itens[0].startsAt)}
              </h3>
              <ul className="flex flex-col gap-3">
                {itens.map((s) => (
                  <ItemSessao key={s.id} sessao={s} agora={agora} onAvisarFalta={falta.abrir} />
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      {falta.dialogo}
    </section>
  );
}

function ItemSessao({
  sessao,
  agora,
  onAvisarFalta,
}: {
  sessao: FamilyClinicSession;
  agora: Date;
  onAvisarFalta: (s: FamilyClinicSession) => void;
}) {
  const cancelada = sessaoCancelada(sessao.status);
  const titulo = tituloSessao(sessao);
  return (
    <li
      className="rounded-2xl border bg-white p-4"
      style={{ borderColor: COR.borda }}
      data-testid="sessao-clinica"
      aria-label={`${titulo}, ${diaCurtoMaiusculo(sessao.startsAt)}, ${horaCurta(sessao.startsAt)}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Etiqueta>{sessao.clinicName}</Etiqueta>
        <span className="text-[15px] font-semibold" style={{ color: COR.apoio }}>
          {STATUS_FAMILIA[sessao.status]}
        </span>
      </div>
      <p
        className={`mt-2 text-[17px] font-semibold ${cancelada ? "line-through" : ""}`}
        style={{ color: COR.texto }}
      >
        {horaCurta(sessao.startsAt)} - {titulo}
      </p>
      <p className="text-[16px]" style={{ color: COR.texto }}>
        {rotuloLocal(sessao.location, sessao.roomName)} · {sessao.childName}
      </p>
      {cancelada && sessao.replacementPlanned && (
        <p className="mt-1 text-[15px]" style={{ color: COR.apoio }}>
          {T.reposicaoPrevista}
        </p>
      )}
      <div className="mt-3">
        <AcoesSessao sessao={sessao} onAvisarFalta={onAvisarFalta} agora={agora} compacto />
      </div>
    </li>
  );
}
