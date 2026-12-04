"use client";

import type { ReactNode } from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { getDict, uiCopy } from "@/lib/i18n";
import { useGlobalSearch } from "./GlobalSearch";

export function EditSearch({ label }: { label: string }) {
  const open = useGlobalSearch();
  return <button type="button" className="ui-button" onClick={(event) => open(event.currentTarget, true)}>{label}</button>;
}

export function CategoryRail({ label, activeCategory, children }: {
  label: string;
  activeCategory: string;
  children: ReactNode;
}) {
  const rail = useRef<HTMLElement>(null);
  const [edges, setEdges] = useState({ left: false, right: false });

  function updateEdges(element: HTMLElement) {
    const left = element.scrollLeft > 1;
    const right = element.scrollWidth - element.clientWidth - element.scrollLeft > 1;
    setEdges((current) => current.left === left && current.right === right ? current : { left, right });
  }

  useLayoutEffect(() => {
    const element = rail.current;
    if (!element) return;

    function revealSelection() {
      if (!element) return;
      const selected = element.querySelector('[aria-current="page"]');
      if (selected) {
        const visible = element.getBoundingClientRect();
        const bounds = selected.getBoundingClientRect();
        const left = bounds.left - visible.left;
        const right = bounds.right - visible.right;
        // Scroll only the category rail so arriving via a filter link keeps the page position.
        if (left < 0) element.scrollLeft += left;
        else if (right > 0) element.scrollLeft += right;
      }
      updateEdges(element);
    }

    revealSelection();
    const observer = new ResizeObserver(revealSelection);
    observer.observe(element);
    for (const tab of element.children) observer.observe(tab);
    return () => observer.disconnect();
  }, [activeCategory]);

  return (
    <div className="category-rail" data-more-left={edges.left} data-more-right={edges.right}>
      <nav ref={rail} aria-label={label} onScroll={(event) => updateEdges(event.currentTarget)}
        className="flex min-w-0 gap-4 overflow-x-auto text-[13px] md:gap-5">{children}</nav>
    </div>
  );
}

export function FocusSearchResults() {
  useEffect(() => {
    if (window.location.hash === "#discover-results") document.getElementById("discover-results")?.focus({ preventScroll: true });
  }, []);
  return null;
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
