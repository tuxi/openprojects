"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import type { SessionState } from "@/lib/api";
import { getDict, uiCopy } from "@/lib/i18n";

export function Header({ locale, sessionState }: { locale: string; sessionState: SessionState }) {
  const t = getDict(locale);
  const ui = uiCopy(locale);
  const pathname = usePathname();
  const root = `/${locale}`;
  const library = `${root}/library`;
  const login = `${root}/login`;
  const nextLocale = locale === "en" ? "zh-Hans" : "en";
  const localizedPath = pathname.startsWith(root) ? pathname.slice(root.length) : "";
  const isDiscover = pathname === root || pathname.startsWith(`${root}/projects/`);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutFailed, setSignOutFailed] = useState(false);

  async function signOut() {
    setSigningOut(true);
    setSignOutFailed(false);
    try {
      const response = await fetch("/api/v1/auth/logout", { method: "POST", credentials: "include" });
      if (!response.ok) throw new Error("Sign-out request failed");
      window.location.replace(root);
    } catch {
      setSignOutFailed(true);
      setSigningOut(false);
    }
  }

  return (
    <header className="border-b border-ink-200">
      <div className="site-wrap flex min-h-[54px] items-stretch gap-3 sm:min-h-[67px] sm:gap-10">
        <Link href={root} aria-label="objc.com" className="wordmark self-center !text-[23px] sm:!text-[33px]">
          objc<span className="wordmark-dot">.</span>com
        </Link>
        <nav aria-label={ui.navigation} className="flex items-stretch gap-3 text-xs font-semibold sm:gap-6 sm:text-sm">
          <Link href={root} aria-current={isDiscover ? "page" : undefined} className="flex items-center border-b-2 border-transparent text-ink-600 hover:text-ink-900 aria-[current=page]:border-ink-900 aria-[current=page]:text-ink-900">
            {t.navDiscover}
          </Link>
          <Link href={library} aria-current={pathname === library ? "page" : undefined} className="flex items-center whitespace-nowrap border-b-2 border-transparent text-ink-600 hover:text-ink-900 aria-[current=page]:border-ink-900 aria-[current=page]:text-ink-900">
            {t.navLibrary}
          </Link>
        </nav>
        <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-4">
          <Link href={`/${nextLocale}${localizedPath}`} lang={nextLocale} aria-label={ui.switchLanguage} className="whitespace-nowrap text-xs font-semibold text-ink-600 hover:text-ink-900">
            {locale === "en" ? "中文" : "EN"}
          </Link>
          {sessionState === "authenticated" ? (
            <button type="button" onClick={signOut} disabled={signingOut} aria-busy={signingOut}
              className="ui-button whitespace-nowrap !min-h-[34px] !px-2.5 !text-xs">
              {ui.signOut}
            </button>
          ) : sessionState === "anonymous" ? (
            <Link href={login} className="ui-button whitespace-nowrap !min-h-[34px] !px-2.5 !text-xs">
              {t.signIn}
            </Link>
          ) : null}
        </div>
      </div>
      {signOutFailed && sessionState === "authenticated" ? (
        <p role="alert" className="site-wrap pb-2 text-right text-xs text-red-700">{ui.signOutFailed}</p>
      ) : null}
    </header>
  );
}
