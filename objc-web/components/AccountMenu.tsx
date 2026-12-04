"use client";

import type { User } from "@objc/api-client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { getDict, uiCopy } from "@/lib/i18n";
import { loginHref } from "@/lib/auth-return";
import { useWebSession } from "./WebSession";

export function AccountMenu({ locale }: { locale: string }) {
  const session = useWebSession();
  const t = getDict(locale);
  const ui = uiCopy(locale);

  if (session.status === "authenticated") return <SignedIn key={session.user.id} locale={locale} user={session.user} />;
  if (session.status === "loading") {
    return <span className="skeleton block h-8 w-8 rounded-full" role="status"><span className="sr-only">{ui.sessionLoading}</span></span>;
  }
  if (session.status === "unavailable") {
    return (
      <button type="button" className="account-trigger px-2 text-xs"
        aria-label={`${ui.sessionUnavailable} ${ui.retry}`} title={ui.sessionUnavailable} onClick={() => void session.refresh()}>
        {ui.retry}
      </button>
    );
  }

  return (
    <div className="relative flex items-center gap-0.5 md:gap-2">
      <Link href={loginHref(locale)} className="ui-button whitespace-nowrap !min-h-11 !border-transparent !px-1.5 !text-xs md:!min-h-10 md:!px-3 md:!text-sm">{t.signIn}</Link>
      <Link href={loginHref(locale, undefined, { register: true })} className="ui-button ui-primary hidden whitespace-nowrap !px-2.5 !text-xs min-[360px]:inline-flex md:!px-3 md:!text-sm">
        {ui.register}
      </Link>
      {session.status === "expired" ? <p role="status" className="account-panel px-3 py-2 text-xs text-ink-600">{ui.sessionExpired}</p> : null}
    </div>
  );
}

function SignedIn({ user, locale }: { user: User; locale: string }) {
  const { invalidate } = useWebSession();
  const pathname = usePathname();
  const ui = uiCopy(locale);
  const t = getDict(locale);
  const panelId = useId();
  const host = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [openedAt, setOpenedAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const name = user.display_name.trim() || user.email.split("@", 1)[0];
  const first = typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter(locale, { granularity: "grapheme" }).segment(name)[Symbol.iterator]().next().value?.segment
    : Array.from(name)[0];
  const initial = first?.toLocaleUpperCase(locale);
  const open = openedAt === pathname;

  useEffect(() => { setOpenedAt(null); }, [pathname]);
  useEffect(() => {
    if (!open) return;
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !host.current?.contains(event.target)) setOpenedAt(null);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  async function signOut() {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const response = await fetch("/api/v1/auth/logout", { method: "POST", cache: "no-store", signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error("Sign-out request failed");
      invalidate(false);
      // A document navigation discards prefetched routes and protected client state.
      window.location.replace(`/${locale}`);
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }

  return (
    <div className="relative" ref={host} onBlur={(event) => {
      // Safari can blur the avatar before dispatching a click on a menu item.
      // Outside pointer events are handled separately.
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpenedAt(null);
    }} onKeyDown={(event) => {
      if (event.key !== "Escape" || !open) return;
      event.preventDefault();
      setOpenedAt(null);
      trigger.current?.focus();
    }}>
      <button ref={trigger} type="button" className="account-trigger" aria-label={ui.accountMenu}
        aria-controls={panelId} aria-expanded={open} onClick={(event) => {
          // Safari does not focus buttons after a pointer click.
          if (!open) event.currentTarget.focus({ preventScroll: true });
          setOpenedAt(open ? null : pathname);
        }}>
        <span className="account-avatar" aria-hidden="true">{initial}</span>
        <span className="hidden max-w-24 truncate md:block lg:max-w-32">{name}</span>
        <svg aria-hidden="true" className="hidden h-3 w-3 shrink-0 md:block" viewBox="0 0 16 16" fill="none">
          <path d="m4 6 4 4 4-4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      <div id={panelId} className="account-panel" hidden={!open}>
        <div className="flex items-start gap-2.5 px-3 pb-3 pt-2.5">
          <span className="account-avatar" aria-hidden="true">{initial}</span>
          <div className="min-w-0 space-y-0.5 [overflow-wrap:anywhere]">
            <p className="text-sm font-semibold">{name}</p>
            <p className="text-xs text-ink-600">{user.email}</p>
          </div>
        </div>
        <div className="border-t border-ink-200 pt-1">
          <Link href={`/${locale}/library`} className="account-item" onClick={() => setOpenedAt(null)}>{t.navLibrary}</Link>
          <button type="button" className="account-item text-ink-600" aria-disabled={busy} aria-busy={busy} onClick={(event) => {
            event.currentTarget.focus({ preventScroll: true });
            void signOut();
          }}>
            {busy ? ui.accountSigningOut : ui.signOut}
          </button>
          {failed ? <p role="alert" className="px-2 pb-2 pt-1 text-xs text-red-700">{ui.signOutFailed}</p> : null}
        </div>
      </div>
    </div>
  );
}
