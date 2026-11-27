import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { Loader2, Mail, Lock, Eye, EyeOff, Baby } from "lucide-react";
import { toast } from "sonner";
import { z } from "zod";
import { AuthShell } from "@/components/auth/AuthShell";
import { AuthInput } from "@/components/auth/AuthInput";
import { signIn, signInWithGoogle } from "@/services/auth.service";
import { signInSchema } from "@/lib/validation";
import { useAuth } from "@/hooks/useAuth";
import { getCareInviteContextServer } from "@/lib/care-sharing.functions";

const TEAL = "#0D9488";
const GOOGLE_ENABLED = import.meta.env.VITE_GOOGLE_OAUTH_ENABLED === "true";

export const Route = createFileRoute("/login")({
  head: () => ({
    meta: [
      { title: "Entrar — TEAmo" },
      { name: "description", content: "Acesse sua conta TEAmo." },
    ],
  }),
  validateSearch: z.object({
    invite:             z.string().optional(),
    therapistInvite:    z.string().optional(),
    clinicInvite:       z.string().optional(),
    profissionalInvite: z.string().optional(),
  }).parse,
  component: LoginPage,
});

function InviteBanner({ ownerName }: { ownerName?: string }) {
  return (
    <div
      className="flex items-center gap-3 rounded-xl px-4 py-3 mb-6"
      style={{ background: "#F0FDFA", border: `1px solid #99F6E4` }}
    >
      <div
        className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg"
        style={{ background: "#CCFBF1" }}
      >
        <Baby size={18} color={TEAL} strokeWidth={1.8} />
      </div>
      <p className="text-sm leading-snug" style={{ color: "#0F766E" }}>
        {ownerName ? (
          <>
            Você foi convidado(a) por <strong>{ownerName}</strong> para acompanhar o cuidado de uma criança no TEAmo.
          </>
        ) : (
          "Faça login para aceitar o convite no TEAmo."
        )}
      </p>
    </div>
  );
}

function LoginPage() {
  const navigate = useNavigate();
  const { user, loading } = useAuth();
  const { invite, therapistInvite, clinicInvite, profissionalInvite } = Route.useSearch();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<{ email?: string; password?: string }>({});
  // Erro de login fica na tela até a pessoa digitar de novo (Design, item 10).
  const [loginError, setLoginError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  // Mensagem do aviso de e-mail não confirmado (null = sem aviso).
  const [emailNotConfirmed, setEmailNotConfirmed] = useState<string | null>(null);
  const [inviteOwnerName, setInviteOwnerName] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  // Busca o nome de quem convidou para personalizar o banner de convite.
  useEffect(() => {
    if (!invite) return;
    let cancelled = false;
    getCareInviteContextServer({ data: { token: invite } })
      .then((ctx) => {
        if (!cancelled && "ownerName" in ctx && ctx.ownerName) {
          setInviteOwnerName(ctx.ownerName);
        }
      })
      .catch(() => { /* mantém a mensagem genérica do banner */ });
    return () => { cancelled = true; };
  }, [invite]);

  useEffect(() => {
    if (!loading && user) {
      if (therapistInvite) {
        navigate({ to: "/convite-terapeuta/$token/aceitar", params: { token: therapistInvite } });
      } else if (profissionalInvite) {
        navigate({ to: "/convite-profissional/$token", params: { token: profissionalInvite } });
      } else if (invite) {
        navigate({ to: "/convite/$token/aceitar", params: { token: invite } });
      } else if (clinicInvite) {
        navigate({ to: "/convite-clinica/$token/aceitar", params: { token: clinicInvite } });
      } else {
        navigate({ to: "/dashboard" });
      }
    }
  }, [loading, user, navigate, invite, therapistInvite, clinicInvite, profissionalInvite]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = signInSchema.safeParse({ email, password });
    if (!parsed.success) {
      const f: typeof errors = {};
      for (const i of parsed.error.issues) {
        const k = i.path[0] as keyof typeof f;
        if (k && !f[k]) f[k] = i.message;
      }
      setErrors(f);
      return;
    }
    setErrors({});
    setLoginError(null);
    setSubmitting(true);
    const res = await signIn(parsed.data.email, parsed.data.password);
    setSubmitting(false);
    if (!res.ok) {
      if (res.emailNotConfirmed) {
        try { sessionStorage.setItem("teamo:pendingEmail", parsed.data.email); } catch { /* ok */ }
        setEmailNotConfirmed(res.error ?? "Seu e-mail ainda não foi confirmado.");
      } else {
        setEmailNotConfirmed(null);
        setLoginError(res.error ?? "Não foi possível entrar. Confira o e-mail e a senha.");
      }
      if (res.rateLimitSeconds) setCooldown(res.rateLimitSeconds);
      return;
    }
    setEmailNotConfirmed(null);
    toast.success("Bem-vindo de volta!");
    if (therapistInvite) {
      navigate({ to: "/convite-terapeuta/$token/aceitar", params: { token: therapistInvite } });
    } else if (profissionalInvite) {
      navigate({ to: "/convite-profissional/$token", params: { token: profissionalInvite } });
    } else if (invite) {
      navigate({ to: "/convite/$token/aceitar", params: { token: invite } });
    } else {
      navigate({ to: "/dashboard" });
    }
  };

  return (
    <AuthShell>
      <div>
        {/* Banner de convite */}
        {(invite || therapistInvite || profissionalInvite) && <InviteBanner ownerName={inviteOwnerName} />}

        <h1 className="text-[28px] font-extrabold leading-tight tracking-tight text-foreground">
          {invite || therapistInvite || profissionalInvite ? "Entre para aceitar o convite" : "Que bom ter você de volta 👋"}
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {therapistInvite
            ? "Entre para aceitar o convite e acompanhar a evolução dos seus pacientes."
            : profissionalInvite
            ? "Entre para acompanhar o desenvolvimento da criança."
            : invite
            ? "Entre para aceitar o convite e acompanhar o cuidado."
            : "Entre para continuar acompanhando o cuidado da sua família."}
        </p>

        <form onSubmit={onSubmit} className="mt-8 flex flex-col gap-4" noValidate>
          {/* E-mail */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="login-email" className="text-sm font-medium text-foreground">
              E-mail
            </label>
            <AuthInput
              id="login-email"
              type="email"
              autoComplete="email"
              placeholder="seu@email.com"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setLoginError(null);
              }}
              disabled={submitting}
              error={!!errors.email}
              leadingIcon={<Mail size={16} />}
            />
            {errors.email && (
              <p className="text-xs text-red-700">{errors.email}</p>
            )}
          </div>

          {/* Senha */}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="login-password" className="text-sm font-medium text-foreground">
              Senha
            </label>
            <AuthInput
              id="login-password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="••••••••"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setLoginError(null);
              }}
              disabled={submitting}
              error={!!errors.password || !!loginError}
              aria-describedby={loginError ? "login-erro" : undefined}
              leadingIcon={<Lock size={16} />}
              trailingIcon={
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Ocultar senha" : "Mostrar senha"}
                  className="relative tap-area text-muted-foreground hover:text-foreground transition-colors"
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              }
            />
            {errors.password && (
              <p className="text-xs text-red-700">{errors.password}</p>
            )}
            {loginError && (
              <p id="login-erro" role="alert" className="text-sm font-medium text-red-700">
                {loginError}
              </p>
            )}
          </div>

          {/* Esqueci a senha */}
          <div className="flex items-center justify-end">
            <Link
              to="/recuperar-senha"
              search={{ email }}
              rel="noreferrer"
              className="relative tap-area text-sm font-medium text-primary hover:underline"
            >
              Esqueci minha senha
            </Link>
          </div>

          {/* Botão entrar */}
          <button
            type="submit"
            disabled={submitting || cooldown > 0}
            className="btn-brand"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Entrando…
              </>
            ) : cooldown > 0 ? (
              `Aguarde ${cooldown}s`
            ) : invite ? (
              "Entrar e aceitar convite"
            ) : (
              "Entrar"
            )}
          </button>

          {/* Aviso de e-mail não confirmado */}
          {emailNotConfirmed && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <span className="mt-0.5 text-base">✉️</span>
              <p role="alert">
                {emailNotConfirmed}{" "}
                <Link to="/verificar-conta" className="font-medium text-primary hover:underline">
                  Digitar o código agora →
                </Link>
              </p>
            </div>
          )}
        </form>

        {/* Divisor social — só exibe se Google estiver habilitado */}
        {GOOGLE_ENABLED && (
          <>
            <div className="relative flex items-center gap-3 my-6">
              <div className="flex-1 h-px bg-border" />
              <span className="text-xs text-muted-foreground">ou continue com</span>
              <div className="flex-1 h-px bg-border" />
            </div>

            <button
              type="button"
              onClick={() => void signInWithGoogle({ invite: invite ?? undefined, therapistInvite: therapistInvite ?? undefined })}
              className="flex items-center justify-center gap-3 w-full h-12 rounded-xl border-[1.5px] border-border bg-white text-sm font-medium text-foreground transition-colors hover:bg-gray-50 active:bg-gray-100"
            >
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
                <path d="M17.64 9.205c0-.639-.057-1.252-.164-1.841H9v3.481h4.844a4.14 4.14 0 01-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615z" fill="#4285F4"/>
                <path d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 009 18z" fill="#34A853"/>
                <path d="M3.964 10.71A5.41 5.41 0 013.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 000 9c0 1.452.348 2.827.957 4.042l3.007-2.332z" fill="#FBBC05"/>
                <path d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 00.957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z" fill="#EA4335"/>
              </svg>
              Entrar com Google
            </button>

            <p className="mt-2 text-center text-xs text-muted-foreground">
              Login com Google disponível apenas para responsáveis e familiares.
            </p>
          </>
        )}

        {/* Footer */}
        <p className="mt-8 text-center text-sm text-muted-foreground">
          Ainda não tem conta?{" "}
          <Link
            to="/cadastro"
            search={invite ? { invite } : {}}
            rel="noreferrer"
            className="relative tap-area font-semibold text-primary hover:underline"
          >
            Cadastre-se
          </Link>
        </p>
      </div>
    </AuthShell>
  );
}
