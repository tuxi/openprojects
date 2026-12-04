"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import type { ApiError } from "@objc/api-client";
import { authDestination } from "@/lib/auth-return";
import { getDict, uiCopy } from "@/lib/i18n";

function Form({ locale }: { locale: string }) {
  const params = useSearchParams();
  const next = authDestination(params.get("next"), locale);
  const t = getDict(locale);
  const ui = uiCopy(locale);

  const mode = params.get("mode") === "register" ? "register" : "login";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setErr(null);
    try {
      const path = mode === "login" ? "/api/v1/auth/login" : "/api/v1/auth/register";
      const body =
        mode === "login"
          ? { email, password }
          : { email, password, display_name: name, locale };
      const res = await fetch(path, {
        method: "POST",
        credentials: "include",
        signal: AbortSignal.timeout(10000),
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const b = await res.json().catch(() => null) as ApiError | null;
        setErr(b?.error?.code === "INVALID_CREDENTIALS" ? ui.authInvalidCredentials
          : res.status === 429 ? ui.authRateLimited
          : ui.authFailed);
        setBusy(false);
        return;
      }
      window.location.replace(next);
    } catch {
      setErr(ui.networkError);
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="auth-title" className="mx-auto w-full max-w-sm">
      <h1 id="auth-title" className="text-[1.75rem] font-bold leading-tight tracking-tight text-ink-900">
        {mode === "login" ? t.signIn : ui.register}
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-ink-600">
        {next.endsWith("#project-access") ? ui.authClaim : ui.authIntro}
      </p>

      {params.get("session") === "expired" ? <p role="status" className="mt-2 text-xs text-ink-600">{ui.sessionExpired}</p> : null}

      <form onSubmit={submit} className="mt-5 flex flex-col gap-3.5 sm:mt-6">
        {mode === "register" ? (
          <label className="block text-sm font-semibold text-ink-900">
            {ui.authDisplayName}
            <input
              autoComplete="nickname"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              className="auth-input mt-1.5"
            />
          </label>
        ) : null}
        <label className="block text-sm font-semibold text-ink-900">
          {ui.authEmail}
          <input
            type="email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="auth-input mt-1.5"
          />
        </label>
        <label className="block text-sm font-semibold text-ink-900">
          {ui.authPassword}
          <input
            type="password"
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={8}
            className="auth-input mt-1.5"
          />
        </label>

        {err ? <p id="auth-error" role="alert" className="text-sm text-red-700">{err}</p> : null}

        <button
          type="submit"
          disabled={busy}
          aria-busy={busy}
          aria-describedby={err ? "auth-error" : undefined}
          className="ui-button ui-primary mt-0.5 !min-h-11 !text-sm"
        >
          {busy ? ui.loading : mode === "login" ? t.signIn : ui.authSignUp}
        </button>
      </form>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-5 border-t border-ink-200">
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            const url = new URL(window.location.href);
            if (mode === "login") url.searchParams.set("mode", "register");
            else url.searchParams.delete("mode");
            window.history.replaceState(null, "", url);
            setErr(null);
          }}
          className="inline-flex min-h-11 items-center text-sm font-medium text-accent-600 underline-offset-4 hover:underline"
        >
          {mode === "login" ? ui.authToSignUp : ui.authToSignIn}
        </button>

        <Link href={`/${locale}`} className="inline-flex min-h-11 items-center text-sm text-ink-600 underline-offset-4 hover:underline">
          {ui.authBack}
        </Link>
      </div>
    </section>
  );
}

export function LoginForm({ locale }: { locale: string }) {
  return (
    <Suspense>
      <Form locale={locale} />
    </Suspense>
  );
}
