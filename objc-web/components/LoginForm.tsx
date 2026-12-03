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

  const [mode, setMode] = useState<"login" | "register">(params.get("mode") === "register" ? "register" : "login");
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
        setErr(b?.error?.message ?? ui.authFailed);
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
    <div className="mx-auto w-full max-w-sm border border-ink-200 bg-white p-6">
      <h1 className="text-[18px] font-medium text-ink-900">
        {mode === "login" ? t.signIn : ui.register}
      </h1>
      <p className="mt-1 text-[12px] text-ink-400">
        {next.endsWith("#project-access") ? ui.authClaim : ui.authIntro}
      </p>

      {params.get("session") === "expired" ? <p role="status" className="mt-2 text-xs text-ink-600">{ui.sessionExpired}</p> : null}

      <form onSubmit={submit} className="mt-5 flex flex-col gap-3">
        {mode === "register" ? (
          <label className="text-[12px] text-ink-600">
            {ui.authDisplayName}
            <input
              autoComplete="nickname"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              className="mt-1 w-full border border-ink-200 px-2 py-1.5 text-[13px] outline-none focus:border-ink-400"
            />
          </label>
        ) : null}
        <label className="text-[12px] text-ink-600">
          {ui.authEmail}
          <input
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="mt-1 w-full border border-ink-200 px-2 py-1.5 text-[13px] outline-none focus:border-ink-400"
          />
        </label>
        <label className="text-[12px] text-ink-600">
          {ui.authPassword}
          <input
            type="password"
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={8}
            className="mt-1 w-full border border-ink-200 px-2 py-1.5 text-[13px] outline-none focus:border-ink-400"
          />
        </label>

        {err ? <p role="alert" className="text-[12px] text-accent-600">{err}</p> : null}

        <button
          type="submit"
          disabled={busy}
          className="border border-ink-900 bg-ink-900 px-3 py-2 text-[13px] text-white disabled:opacity-60"
        >
          {busy ? ui.loading : mode === "login" ? t.signIn : ui.authSignUp}
        </button>
      </form>

      <button
        type="button"
        disabled={busy}
        onClick={() => { setMode(mode === "login" ? "register" : "login"); setErr(null); }}
        className="mt-3 text-[12px] text-ink-600 underline"
      >
        {mode === "login" ? ui.authToSignUp : ui.authToSignIn}
      </button>

      <Link href={`/${locale}`} className="mt-4 block text-[11px] text-ink-400">
        ← {ui.authBack}
      </Link>
    </div>
  );
}

export function LoginForm({ locale }: { locale: string }) {
  return (
    <Suspense>
      <Form locale={locale} />
    </Suspense>
  );
}
