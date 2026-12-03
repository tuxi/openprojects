"use client";

import Link from "next/link";
import { Suspense } from "react";
import { LocaleSwitch } from "./LocaleSwitch";
import { usePathname } from "next/navigation";
import { AccountMenu } from "./AccountMenu";
import { getDict, uiCopy } from "@/lib/i18n";

export function Header({ locale }: { locale: string }) {
  const t = getDict(locale);
  const ui = uiCopy(locale);
  const pathname = usePathname();
  const root = `/${locale}`;
  const library = `${root}/library`;
  const localizedPath = pathname.startsWith(root) ? pathname.slice(root.length) : "";
  const isAuth = localizedPath === "/login";
  const isDiscover = pathname === root || pathname.startsWith(`${root}/projects/`);
  return (
    <header className="border-b border-ink-200">
      <div className="site-wrap flex min-h-[54px] items-stretch gap-3 sm:min-h-[67px] sm:gap-10">
        <Link href={root} aria-label="objc.com" className="wordmark self-center !text-[23px] sm:!text-[33px]">
          objc<span className="wordmark-dot">.</span>com
        </Link>
        {!isAuth ? <nav aria-label={ui.navigation} className="flex items-stretch gap-3 text-xs font-semibold sm:gap-6 sm:text-sm">
          <Link href={root} aria-current={isDiscover ? "page" : undefined} className="flex items-center border-b-2 border-transparent text-ink-600 hover:text-ink-900 aria-[current=page]:border-ink-900 aria-[current=page]:text-ink-900">
            {t.navDiscover}
          </Link>
          <Link href={library} aria-current={pathname === library ? "page" : undefined} className="flex items-center whitespace-nowrap border-b-2 border-transparent text-ink-600 hover:text-ink-900 aria-[current=page]:border-ink-900 aria-[current=page]:text-ink-900">
            {t.navLibrary}
          </Link>
        </nav> : null}
        <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-4">
          <Suspense fallback={<span aria-hidden="true" className="w-5" />}>
            <LocaleSwitch locale={locale} path={localizedPath} />
          </Suspense>
          {!isAuth ? <AccountMenu locale={locale} /> : null}
        </div>
      </div>
    </header>
  );
}
