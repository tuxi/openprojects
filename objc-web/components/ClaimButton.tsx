"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function ClaimButton({
  offerId,
  locale,
  label,
  scopeLabel,
}: {
  offerId: string;
  locale: string;
  label: string;
  scopeLabel?: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function claim() {
    setBusy(true);
    setErr(null);
    try {
      const res = await fetch("/api/v1/entitlements", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ offer_id: offerId }),
      });
      if (res.status === 401) {
        router.push(`/${locale}/login?next=/${locale}/library`);
        return;
      }
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setErr(body?.error?.message ?? "领取失败");
        return;
      }
      router.push(`/${locale}/library`);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={claim}
        disabled={busy}
        className="w-full border border-ink-900 bg-ink-900 px-2 py-1.5 text-[12px] text-white disabled:opacity-60"
      >
        {busy ? "…" : label}
      </button>
      {scopeLabel ? <p className="mt-1 text-[10px] text-ink-400">{scopeLabel}</p> : null}
      {err ? <p className="mt-1 text-[11px] text-accent-600">{err}</p> : null}
    </div>
  );
}
