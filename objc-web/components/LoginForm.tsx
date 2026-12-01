"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";

function Form({ locale }: { locale: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get("next") ?? `/${locale}/library`;
  const zh = locale !== "en";

  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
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
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const b = await res.json().catch(() => null);
        setErr(b?.error?.message ?? (zh ? "操作失败" : "Failed"));
        return;
      }
      router.replace(next);
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto w-full max-w-sm border border-ink-200 bg-white p-6">
      <h1 className="text-[18px] font-medium text-ink-900">
        {mode === "login" ? (zh ? "登录" : "Sign in") : zh ? "注册" : "Create account"}
      </h1>
      <p className="mt-1 text-[12px] text-ink-400">
        {zh ? "免费项目登录后即可领取" : "Sign in to claim free projects"}
      </p>

      <form onSubmit={submit} className="mt-5 flex flex-col gap-3">
        {mode === "register" ? (
          <label className="text-[12px] text-ink-600">
            {zh ? "昵称" : "Display name"}
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              className="mt-1 w-full border border-ink-200 px-2 py-1.5 text-[13px] outline-none focus:border-ink-400"
            />
          </label>
        ) : null}
        <label className="text-[12px] text-ink-600">
          {zh ? "邮箱" : "Email"}
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="mt-1 w-full border border-ink-200 px-2 py-1.5 text-[13px] outline-none focus:border-ink-400"
          />
        </label>
        <label className="text-[12px] text-ink-600">
          {zh ? "密码（至少 8 位）" : "Password (min 8)"}
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={8}
            className="mt-1 w-full border border-ink-200 px-2 py-1.5 text-[13px] outline-none focus:border-ink-400"
          />
        </label>

        {err ? <p className="text-[12px] text-accent-600">{err}</p> : null}

        <button
          type="submit"
          disabled={busy}
          className="border border-ink-900 bg-ink-900 px-3 py-2 text-[13px] text-white disabled:opacity-60"
        >
          {busy ? "…" : mode === "login" ? (zh ? "登录" : "Sign in") : zh ? "注册并登录" : "Create account"}
        </button>
      </form>

      <button
        type="button"
        onClick={() => setMode(mode === "login" ? "register" : "login")}
        className="mt-3 text-[12px] text-ink-600 underline"
      >
        {mode === "login" ? (zh ? "没有账号？注册" : "No account? Sign up") : zh ? "已有账号？登录" : "Have an account? Sign in"}
      </button>

      <Link href={`/${locale}`} className="mt-4 block text-[11px] text-ink-400">
        ← {zh ? "返回发现页" : "Back to discover"}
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
