"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { uiCopy } from "@/lib/i18n";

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
  const ui = uiCopy(locale);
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
        setErr(body?.error?.message ?? ui.claimError);
        return;
      }
      router.push(`/${locale}/library`);
    } catch {
      setErr(ui.claimError);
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
        className="ui-button ui-primary w-full !min-h-11 justify-between" aria-busy={busy}
      >
        {busy ? ui.loading : label}
        {!busy ? <span aria-hidden="true">→</span> : null}
      </button>
      {scopeLabel ? <p className="mt-1 text-[10px] text-ink-400">{scopeLabel}</p> : null}
      {err ? <p role="alert" className="mt-2 text-xs text-red-700">{err}</p> : null}
    </div>
  );
}
