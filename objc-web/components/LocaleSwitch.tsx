"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { uiCopy } from "@/lib/i18n";

export function LocaleSwitch({ locale, path }: { locale: string; path: string }) {
  const params = useSearchParams();
  const [anchor, setAnchor] = useState("");
  useEffect(() => {
    function update() { setAnchor(window.location.hash); }
    update();
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, [path]);
  const nextLocale = locale === "en" ? "zh-Hans" : "en";
  const query = params.toString();
  return (
    <Link href={`/${nextLocale}${path}${query ? `?${query}` : ""}${anchor}`} lang={nextLocale} aria-label={uiCopy(locale).switchLanguage}
      className="inline-flex min-h-11 min-w-10 items-center justify-center rounded-lg whitespace-nowrap text-xs font-semibold text-ink-600 hover:bg-ink-50 hover:text-ink-900 active:bg-accent-50 md:min-h-10">
      {locale === "en" ? "中文" : "EN"}
    </Link>
  );
}
