"use client";

import type { ReactNode } from "react";
import { useRef } from "react";
import { getDict, uiCopy } from "@/lib/i18n";

export function EditSearch({ label }: { label: string }) {
  return (
    <button type="button" className="ui-button" onClick={() => {
      const input = document.getElementById("discover-query");
      if (input instanceof HTMLInputElement) {
        input.focus();
        input.select();
      }
    }}>{label}</button>
  );
}

export function MobileFilters({ locale, activeCount, children }: { locale: string; activeCount: number; children: ReactNode }) {
  const details = useRef<HTMLDetailsElement>(null);
  const toggle = useRef<HTMLElement>(null);
  function close(restoreTrigger = false) {
    if (!details.current) return;
    details.current.open = false;
    if (restoreTrigger) {
      toggle.current?.focus();
    } else {
      const results = document.getElementById("discover-results");
      results?.focus({ preventScroll: true });
      results?.scrollIntoView({ block: "nearest" });
    }
  }
  return (
    <details ref={details} className="mb-2 rounded-lg border border-ink-200 md2:hidden" onKeyDown={(event) => {
      if (event.key === "Escape" && details.current?.open) { event.preventDefault(); close(true); }
    }}>
      <summary ref={toggle} className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-sm font-semibold">
        {getDict(locale).filters}
        {activeCount > 0 ? <span className="tag">{activeCount}</span> : null}
        <span className="ml-auto text-ink-500" aria-hidden="true">⌄</span>
      </summary>
      {children}
      <div className="border-t border-ink-200 px-3 py-2">
        <button type="button" className="ui-button w-full !min-h-11" onClick={() => close()}>
          {uiCopy(locale).viewResults}
        </button>
      </div>
    </details>
  );
}
