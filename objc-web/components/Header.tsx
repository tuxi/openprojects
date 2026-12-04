"use client";

import Link from "next/link";
import { Suspense } from "react";
import { LocaleSwitch } from "./LocaleSwitch";
import { usePathname } from "next/navigation";
import { GlobalSearchTrigger } from "./GlobalSearch";
import { useWebSession } from "./WebSession";
import { AccountMenu } from "./AccountMenu";
import { getDict, uiCopy } from "@/lib/i18n";

export function Header({ locale }: { locale: string }) {
  const t = getDict(locale);
  const ui = uiCopy(locale);
  const pathname = usePathname();
  const session = useWebSession();
  const root = `/${locale}`;
  const library = `${root}/library`;
  const localizedPath = pathname.startsWith(root) ? pathname.slice(root.length) : "";
  const compact = localizedPath === "/login" || localizedPath.startsWith("/preview/");
  const isDiscover = pathname === root || pathname.startsWith(`${root}/projects/`);
  return (
    <header className="border-b border-ink-200">
      <div className="site-wrap flex h-14 items-stretch gap-6 md:h-16 md:gap-5 lg:gap-10">
        <Link href={root} aria-label="objc.com" className="wordmark self-center !text-[23px] md:!text-[30px]">
          objc<span className="wordmark-dot">.</span>com
        </Link>
        {!compact ? <nav aria-label={ui.navigation} className="hidden items-stretch gap-4 text-sm font-semibold md:flex lg:gap-6">
          <Link href={root} aria-current={isDiscover ? "page" : undefined} className="flex items-center border-b-2 border-transparent text-ink-600 hover:text-ink-900 aria-[current=page]:border-accent-600 aria-[current=page]:text-ink-900">
            {t.navDiscover}
          </Link>
          {session.status === "authenticated" ? <Link href={library} aria-current={pathname === library ? "page" : undefined} className="flex items-center whitespace-nowrap border-b-2 border-transparent text-ink-600 hover:text-ink-900 aria-[current=page]:border-accent-600 aria-[current=page]:text-ink-900">
            {t.navLibrary}
          </Link> : null}
        </nav> : null}
        <div className="ml-auto flex shrink-0 items-center gap-0.5 md:gap-2">
          {!compact ? <GlobalSearchTrigger locale={locale} /> : null}
          <Suspense fallback={<span aria-hidden="true" className="w-5" />}>
            <LocaleSwitch locale={locale} path={localizedPath} />
          </Suspense>
          {!compact ? <AccountMenu locale={locale} /> : null}
        </div>
      </div>
    </header>
  );
}
