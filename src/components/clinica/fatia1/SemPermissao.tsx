import { Link } from "@tanstack/react-router";
import { Lock } from "lucide-react";
import { NOME_DO_PAPEL, type PapelClinica } from "./papeis";

/** Estado "Sem permissão (papel)" do doc 52, seção 2.2. Não mostra nenhum dado. */
export function SemPermissao({ papel }: { papel: PapelClinica | null }) {
  const nome = papel ? NOME_DO_PAPEL[papel] : "sua conta";
  return (
    <section
      aria-labelledby="sem-permissao-titulo"
      className="mx-auto mt-10 flex max-w-md flex-col items-center gap-4 rounded-xl bg-white px-6 py-8 text-center"
      style={{ border: "0.5px solid #E5E7EB" }}
    >
      <div
        className="flex h-12 w-12 items-center justify-center rounded-full"
        style={{ background: "#EEF2FF" }}
      >
        <Lock size={22} color="#4F46E5" aria-hidden="true" />
      </div>
      <h1 id="sem-permissao-titulo" className="text-lg font-bold text-gray-900">
        Esta tela não faz parte do seu acesso
      </h1>
      <p className="text-base text-gray-700">
        Seu acesso de {nome} não inclui esta tela. Fale com a coordenação da clínica.
      </p>
      <Link
        to="/clinica"
        className="inline-flex min-h-11 items-center justify-center rounded-lg bg-indigo-600 px-5 text-base font-semibold text-white hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-600 focus-visible:ring-offset-2"
      >
        Voltar para Hoje
      </Link>
    </section>
  );
}

/** "Não encontrado ou de outra clínica": o mesmo texto nos dois casos (2.2). */
export function NaoEncontrado() {
  return (
    <section
      aria-labelledby="nao-encontrado-titulo"
      className="mx-auto mt-10 flex max-w-md flex-col items-center gap-4 rounded-xl bg-white px-6 py-8 text-center"
      style={{ border: "0.5px solid #E5E7EB" }}
    >
      <h1 id="nao-encontrado-titulo" className="text-lg font-bold text-gray-900">
        Não encontramos esta página
      </h1>
      <p className="text-base text-gray-700">
        Não encontramos esta página. Ela pode ter sido removida ou você não tem acesso.
      </p>
      <Link
        to="/clinica"
        className="inline-flex min-h-11 items-center justify-center rounded-lg bg-indigo-600 px-5 text-base font-semibold text-white hover:bg-indigo-700"
      >
        Voltar para Hoje
      </Link>
    </section>
  );
}

/** Erro de carga: nunca parece vazio (2.2). */
export function ErroDeCarga({ oque, onTentar }: { oque: string; onTentar: () => void }) {
  return (
    <div
      role="alert"
      className="flex flex-col gap-3 rounded-xl px-4 py-4"
      style={{ background: "#FFFBEB", border: "1px solid #FDE68A" }}
    >
      <p className="text-base" style={{ color: "#92400E" }}>
        Não conseguimos carregar {oque}. Isso não quer dizer que esteja vazio. Tente de novo.
      </p>
      <button
        type="button"
        onClick={onTentar}
        className="inline-flex min-h-11 w-fit items-center rounded-lg bg-white px-4 text-base font-semibold text-indigo-700"
        style={{ border: "1px solid #8A9199" }}
      >
        Tentar de novo
      </button>
    </div>
  );
}
