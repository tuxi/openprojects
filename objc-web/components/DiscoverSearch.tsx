"use client";

import { useEffect, useRef, useState } from "react";
import type { ParamMap } from "@/components/FilterPanel";
import { getDict, uiCopy } from "@/lib/i18n";

export function DiscoverSearch({ locale, params }: { locale: string; params: ParamMap }) {
  const t = getDict(locale);
  const ui = uiCopy(locale);
  const input = useRef<HTMLInputElement>(null);
  const [shortcutReady, setShortcutReady] = useState(false);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (
        event.key !== "/" || event.altKey || event.ctrlKey || event.metaKey ||
        document.querySelector("dialog[open]") ||
        (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.closest("input, textarea, select")))
      ) return;
      event.preventDefault();
      input.current?.focus();
    }
    window.addEventListener("keydown", onKey);
    setShortcutReady(true);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <form role="search" action={`/${locale}`} className="search-box flex min-w-0 items-center gap-2 rounded-[10px] border border-ink-300 py-1 pl-3 pr-1 sm:gap-3">
      {Object.entries(params).flatMap(([name, values]) => name === "q" || name === "page" ? [] :
        values.map((value, index) => <input type="hidden" key={`${name}:${index}`} name={name} value={value} />))}
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" aria-hidden="true" className="h-5 w-5 shrink-0 text-ink-400">
        <circle cx="10.8" cy="10.8" r="6.3" />
        <path d="m15.6 15.6 4 4" />
      </svg>
      <input
        key={params.q?.[0] ?? ""}
        id="discover-query"
        ref={input}
        name="q"
        type="search"
        defaultValue={params.q?.[0]}
        aria-label={ui.search}
        placeholder={t.searchPlaceholder}
        className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none focus-visible:outline-none"
      />
      <kbd aria-hidden="true" title={shortcutReady ? ui.searchShortcut : undefined} className={`hidden rounded border border-ink-200 px-1.5 py-0.5 text-xs text-ink-400 lg:block ${shortcutReady ? "" : "invisible"}`}>/</kbd>
      <button type="submit" className="ui-button ui-primary shrink-0">{ui.search}</button>
    </form>
  );
}
