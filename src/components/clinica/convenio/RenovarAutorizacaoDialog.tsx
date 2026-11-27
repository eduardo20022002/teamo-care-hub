// R4-D2 · Renovar autorização: um caminho só, com formulário (REVISAO-CONVENIOS
// P1-3/P1-4; doc 65 P-04). Nada muda com um clique: número, senha, quantidade,
// início e validade vêm do formulário. A autorização anterior não é encerrada;
// ela vale até vencer ou esgotar, e as sessões que cabiam nela seguem cobertas.
import { useId, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { X } from "lucide-react";
import { toast } from "sonner";
import { authHeaders } from "@/lib/auth-headers";
import { renewAuthorizationServer } from "@/lib/clinic-insurance.functions";
import { validateAuthorizationInput } from "@/lib/clinic-insurance.rules";

export interface RenovacaoForm {
  authorizationNumber: string;
  password: string;
  sessionsAuthorized: string;
  validFrom: string;
  validUntil: string;
}

/** Erros do formulário em linguagem simples (vazio = pode enviar). */
export function renovacaoErros(f: RenovacaoForm): string[] {
  const errors = validateAuthorizationInput({
    specialty: "ok",
    authorizationNumber: f.authorizationNumber,
    validFrom: f.validFrom,
    validUntil: f.validUntil,
    sessionsAuthorized: Number.parseInt(f.sessionsAuthorized, 10),
  });
  if (!f.password.trim()) errors.unshift("Informe a senha da guia.");
  return errors;
}

export interface RenovarAutorizacaoDialogProps {
  clinicId: string;
  previousId: string;
  /** Sugestão de início: o dia seguinte ao fim da anterior. */
  suggestedFrom?: string;
  onDone: () => void;
  onClose: () => void;
  /** Queries a invalidar depois de renovar. */
  invalidateKeys?: unknown[][];
}

export function RenovarAutorizacaoDialog({
  clinicId,
  previousId,
  suggestedFrom,
  onDone,
  onClose,
  invalidateKeys = [],
}: RenovarAutorizacaoDialogProps) {
  const uid = useId();
  const qc = useQueryClient();
  const renew = useServerFn(renewAuthorizationServer);
  const [form, setForm] = useState<RenovacaoForm>({
    authorizationNumber: "",
    password: "",
    sessionsAuthorized: "",
    validFrom: suggestedFrom ?? "",
    validUntil: "",
  });
  const [loading, setLoading] = useState(false);
  const [tried, setTried] = useState(false);
  const errors = renovacaoErros(form);
  const set = (k: keyof RenovacaoForm) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setTried(true);
    if (errors.length || loading) return;
    setLoading(true);
    try {
      const res = await renew({
        data: {
          clinicId,
          previousId,
          authorizationNumber: form.authorizationNumber.trim(),
          password: form.password.trim(),
          sessionsAuthorized: Number.parseInt(form.sessionsAuthorized, 10),
          validFrom: form.validFrom,
          validUntil: form.validUntil,
        },
        headers: await authHeaders(),
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(
        res.movedSessions > 0
          ? `Renovação cadastrada. ${res.movedSessions} sessão(ões) passaram para a nova autorização.`
          : "Renovação cadastrada.",
      );
      for (const k of invalidateKeys) qc.invalidateQueries({ queryKey: k });
      onDone();
    } catch {
      toast.error("Não conseguimos renovar agora. Nada foi alterado. Tente de novo.");
    } finally {
      setLoading(false);
    }
  }

  const field =
    "min-h-[44px] px-3 py-2 rounded-lg border border-gray-200 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-300";
  const titleId = `${uid}-titulo`;

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="bg-white rounded-xl w-full max-w-sm flex flex-col"
        style={{ border: "0.5px solid #E5E7EB" }}
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100">
          <h2 id={titleId} className="text-base font-semibold text-gray-900">
            Renovar autorização
          </h2>
          <button
            type="button"
            aria-label="Fechar"
            onClick={onClose}
            className="inline-flex items-center justify-center min-h-[44px] min-w-[44px] text-gray-400 hover:text-gray-600"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="p-5 flex flex-col gap-4" noValidate>
          <p className="text-xs text-gray-600">
            A autorização anterior continua valendo até a validade dela. As sessões que ainda cabem
            nela seguem cobertas.
          </p>
          <label className="flex flex-col gap-1 text-xs font-medium text-gray-700">
            Número da nova autorização
            <input
              className={field}
              value={form.authorizationNumber}
              onChange={set("authorizationNumber")}
              required
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-gray-700">
            Senha da guia
            <input
              className={field}
              value={form.password}
              onChange={set("password")}
              autoComplete="off"
              maxLength={20}
              required
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-gray-700">
            Quantidade de sessões liberadas
            <input
              type="number"
              min={1}
              inputMode="numeric"
              className={field}
              value={form.sessionsAuthorized}
              onChange={set("sessionsAuthorized")}
              required
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-gray-700">
            Início
            <input
              type="date"
              className={field}
              value={form.validFrom}
              onChange={set("validFrom")}
              required
            />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-gray-700">
            Validade
            <input
              type="date"
              className={field}
              value={form.validUntil}
              onChange={set("validUntil")}
              required
            />
          </label>
          {tried && errors.length > 0 && (
            <ul className="text-xs text-red-700 list-disc pl-4" aria-live="polite">
              {errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
          <div className="flex gap-3 justify-end">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 py-2 rounded-lg border border-gray-200 text-sm text-gray-600 hover:bg-gray-50 transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={loading}
              className="min-h-[44px] px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-semibold transition-colors disabled:opacity-60"
            >
              {loading ? "Salvando..." : "Salvar renovação"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default RenovarAutorizacaoDialog;
