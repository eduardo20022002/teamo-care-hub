// Conteúdo de uma linha da lista de Pacientes (T2) e etiquetas da ficha (T4).
// Componente puro (sem roteador nem servidor): a rota envolve com o Link.

import { ESPECIALIDADE_ROTULO, FORMA_PAGAMENTO_ROTULO } from "./glossario";
import type { PacienteResumo } from "./pacientes-contrato";
import { etiquetaFamilia, idadeTexto } from "./pacientes";

const ESTILO_ETIQUETA = {
  neutro: { background: "#F1F3F5", color: "#343A40" },
  ok: { background: "#DCFCE7", color: "#15803D" },
  atencao: { background: "#FFFBEB", color: "#B45309" },
} as const;

/** Etiqueta de status: sempre texto, 14 px (doc 52, 2.1 e 2.4). */
export function EtiquetaPaciente({
  texto,
  tom = "neutro",
}: {
  texto: string;
  tom?: keyof typeof ESTILO_ETIQUETA;
}) {
  return (
    <span
      className="inline-flex items-center rounded-full px-2.5 py-0.5 text-sm font-medium"
      style={ESTILO_ETIQUETA[tom]}
    >
      {texto}
    </span>
  );
}

/** Etiquetas de pagamento e de família; o que o servidor não informou não aparece. */
export function EtiquetasDoPaciente({ paciente }: { paciente: PacienteResumo }) {
  const familia = etiquetaFamilia(paciente);
  const pagamento = paciente.formaPagamento
    ? FORMA_PAGAMENTO_ROTULO[paciente.formaPagamento]
    : null;
  if (!familia && !pagamento && !paciente.arquivado) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {paciente.arquivado && <EtiquetaPaciente texto="Arquivado" />}
      {pagamento && <EtiquetaPaciente texto={pagamento} />}
      {familia && (
        <EtiquetaPaciente texto={familia} tom={paciente.familiaConectada ? "ok" : "atencao"} />
      )}
    </div>
  );
}

export function linhaDeApoio(paciente: PacienteResumo, hoje?: string): string {
  const partes: string[] = [];
  const idade = idadeTexto(paciente.nascimento, hoje);
  if (idade) partes.push(idade);
  const esp = (paciente.especialidades ?? []).map((e) => ESPECIALIDADE_ROTULO[e] ?? e);
  if (esp.length) partes.push(esp.join(", "));
  return partes.join(" · ");
}

export function PacienteLinhaConteudo({
  paciente,
  hoje,
}: {
  paciente: PacienteResumo;
  hoje?: string;
}) {
  const apoio = linhaDeApoio(paciente, hoje);
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1.5 md:flex-row md:items-center md:justify-between md:gap-4">
      <div className="min-w-0">
        <p className="break-words text-base font-semibold text-gray-900">{paciente.nome}</p>
        {apoio && <p className="break-words text-sm text-gray-700">{apoio}</p>}
      </div>
      <EtiquetasDoPaciente paciente={paciente} />
    </div>
  );
}
