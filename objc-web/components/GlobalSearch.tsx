"use client";

import type { ProjectSummary } from "@objc/api-client";
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { getDict, uiCopy } from "@/lib/i18n";

type OpenSearch = (trigger: HTMLElement, keepFilters?: boolean) => void;
const SearchContext = createContext<OpenSearch | null>(null);

export function useGlobalSearch() {
  const open = useContext(SearchContext);
  if (!open) throw new Error("GlobalSearch is required");
  return open;
}

export function GlobalSearchTrigger({ locale }: { locale: string }) {
  const ui = uiCopy(locale);
  const open = useGlobalSearch();
  return (
    <button id="global-search-trigger" type="button" className="header-search"
      aria-label={ui.globalSearch} aria-haspopup="dialog" aria-keyshortcuts="/" title={ui.searchShortcut}
      onClick={(event) => open(event.currentTarget)}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" className="size-[18px] shrink-0" aria-hidden="true">
        <circle cx="10.5" cy="10.5" r="5.8" /><path d="m15 15 4.4 4.4" />
      </svg>
      <span className="hidden md:block">{ui.searchTrigger}</span>
      <kbd aria-hidden="true" className="ml-auto hidden rounded border border-ink-200 bg-white px-1.5 text-xs font-normal md:block">/</kbd>
    </button>
  );
}

export function GlobalSearch({ locale, children }: { locale: string; children: ReactNode }) {
  const ui = uiCopy(locale);
  const path = usePathname();
  const root = `/${locale}`;
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const restore = useRef<HTMLElement | null>(null);
  const params = useRef<URLSearchParams>(new URLSearchParams());
  const [isOpen, setIsOpen] = useState(false);
  const [showExamples, setShowExamples] = useState(true);
  const [canSubmit, setCanSubmit] = useState(false);
  const [examples, setExamples] = useState<string[]>([]);

  const open = useCallback<OpenSearch>((trigger, keepFilters = false) => {
    const panel = dialog.current;
    const field = input.current;
    if (!field || !panel || panel.open || document.querySelector("dialog[open]")) return;
    const current = new URLSearchParams(window.location.search);
    params.current = keepFilters ? current : new URLSearchParams();
    params.current.delete("page");
    setShowExamples(!keepFilters || Array.from(params.current.keys()).every(key => key === "q" || key === "sort"));
    restore.current = trigger;
    field.value = path === root ? current.get("q") ?? "" : "";
    setCanSubmit(!!field.value.trim());
    panel.showModal();
    field.focus();
    field.select();
    setIsOpen(true);
  }, [path, root]);

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.key !== "/" || event.defaultPrevented || event.repeat || event.isComposing ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || document.querySelector("dialog[open]")) return;
      const target = event.target;
      if (target instanceof HTMLElement &&
        (target.isContentEditable || target.closest("input, textarea, select, [role=textbox], [role=combobox]"))) return;
      const trigger = document.getElementById("global-search-trigger");
      if (!trigger) return;
      event.preventDefault();
      open(trigger);
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, [open]);

  useEffect(() => {
    if (!isOpen || !showExamples) return;
    const request = new AbortController();
    const query = new URLSearchParams({ locale, page_size: "3" });
    async function loadExamples() {
      try {
        const response = await fetch(`/api/v1/projects?${query}`, { signal: request.signal });
        if (!response.ok) return;
        const payload = await response.json() as { data?: ProjectSummary[] };
        if (!request.signal.aborted) setExamples(Array.from(new Set((payload.data ?? []).map(project => project.title))).slice(0, 3));
      } catch {
        // Search remains usable if suggestions cannot be loaded.
      }
    }
    void loadExamples();
    return () => request.abort();
  }, [isOpen, locale, showExamples]);

  function submit(term: string) {
    const q = term.trim();
    if (!q) return;
    params.current.set("q", q);
    // Fresh navigation uses the same Discover loading and error boundaries as a URL search.
    window.location.assign(`${root}?${params.current}#discover-results`);
  }

  return (
    <SearchContext.Provider value={open}>
      {children}
      <dialog ref={dialog} className="ui-dialog global-search-dialog" aria-labelledby="global-search-title"
        onClose={() => {
          setIsOpen(false);
          requestAnimationFrame(() => { if (!dialog.current?.open) restore.current?.focus(); });
        }}
        onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}
        onKeyDown={(event) => {
          if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.stopPropagation();
          dialog.current?.close();
        }}>
        <div className="p-4 sm:p-5">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h2 id="global-search-title" className="text-lg font-semibold tracking-tight">{ui.globalSearch}</h2>
            <button type="button" className="ui-button !size-11 !border-transparent !p-0" aria-label={ui.close} onClick={() => dialog.current?.close()}>×</button>
          </div>
          <form role="search" className="flex gap-2" onSubmit={(event) => { event.preventDefault(); submit(input.current?.value ?? ""); }}>
            <input ref={input} type="search" aria-label={ui.search} autoComplete="off"
              placeholder={getDict(locale).searchPlaceholder} className="auth-input min-w-0 flex-1"
              onChange={(event) => setCanSubmit(!!event.currentTarget.value.trim())} />
            <button type="submit" disabled={!canSubmit} className="ui-button ui-primary shrink-0">{ui.search}</button>
          </form>
          <p className="mt-2 text-sm text-ink-600">{ui.globalSearchHint}</p>
          {showExamples && examples.length ? (
            <div className="mt-4 border-t border-ink-200 pt-3">
              <p className="mb-1 text-xs text-ink-600">{ui.searchExamples}</p>
              <ul>{examples.map(title => (
                <li key={title}><button type="button" onClick={() => submit(title)}
                  className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg px-2 text-left text-sm hover:bg-ink-50 active:bg-accent-50">
                  <span className="min-w-0 break-words">{title}</span><span aria-hidden="true">↗</span>
                </button></li>
              ))}</ul>
            </div>
          ) : null}
        </div>
        <p className="hidden border-t border-ink-200 bg-ink-50 px-5 py-2 text-xs text-ink-600 sm:block">{ui.searchKeyHelp}</p>
      </dialog>
    </SearchContext.Provider>
  );
}
