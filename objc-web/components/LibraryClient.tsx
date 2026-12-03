"use client";

import type { ApiError, ArtifactBrief, LibraryItem, operations } from "@objc/api-client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { loginHref } from "@/lib/auth-return";
import { useWebSession } from "./WebSession";
import { formatFileSize } from "@/lib/format";
import { getDict, providerLabel, uiCopy } from "@/lib/i18n";

type DownloadOperation = operations["requestDownload"];
type DownloadResponse = DownloadOperation["responses"][200]["content"]["application/json"];
type DownloadInput = DownloadOperation["requestBody"]["content"]["application/json"];

export function LibraryClient({ locale }: { locale: string }) {
  const session = useWebSession();
  return <LibraryView key={`${locale}:${session.status === "authenticated" ? session.user.id : session.status}`} locale={locale} />;
}

function LibraryView({ locale }: { locale: string }) {
  const session = useWebSession();
  const { invalidate, refresh, status: sessionStatus } = session;
  const t = getDict(locale);
  const ui = uiCopy(locale);
  const loginPath = loginHref(locale, `/${locale}/library`, { expired: sessionStatus === "expired" });
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const request = useRef<AbortController | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [external, setExternal] = useState<DownloadResponse["data"]>();
  const [copyStatus, setCopyStatus] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const code = useRef<HTMLElement>(null);
  const downloadTrigger = useRef<HTMLButtonElement>(null);

  const load = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    setStatus("loading");
    try {
      const response = await fetch(`/api/v1/library?locale=${encodeURIComponent(locale)}`, { cache: "no-store", signal });
      if (signal.aborted) return;
      if (response.status === 401) {
        invalidate(true);
        return;
      }
      if (!response.ok) throw new Error("Library request failed");
      const payload = await response.json() as { data: LibraryItem[] };
      if (signal.aborted) return;
      setItems(payload.data ?? []);
      setStatus("ready");
    } catch {
      if (!signal.aborted) setStatus("error");
    }
  }, [locale, invalidate]);

  useEffect(() => {
    if (sessionStatus !== "authenticated") return;
    void load();
    return () => request.current?.abort();
  }, [load, sessionStatus]);

  useEffect(() => {
    if (external && !dialog.current?.open) dialog.current?.showModal();
  }, [external]);

  async function download(file: ArtifactBrief, trigger: HTMLButtonElement) {
    setBusy(file.id);
    setMessage("");
    downloadTrigger.current = trigger;
    try {
      const input: DownloadInput = { artifact_id: file.id };
      const response = await fetch("/api/v1/downloads", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(input),
      });
      if (response.status === 401) {
        invalidate(true);
        window.location.assign(loginHref(locale, `/${locale}/library`, { expired: true }));
        return;
      }
      if (!response.ok) {
        const failure = await response.json().catch(() => null) as ApiError | null;
        setMessage(failure?.error?.message ?? (response.status === 404 ? ui.noChannel : ui.downloadDenied));
        return;
      }
      const payload = await response.json() as DownloadResponse;
      const signed = payload.data;
      if (!signed?.url || !["http:", "https:"].includes(new URL(signed.url).protocol)) {
        setMessage(ui.noChannel);
        return;
      }
      if (signed.kind === "platform") {
        // Keep the exact server-signed URL, including its object version and expiration.
        window.location.assign(signed.url);
      } else if (signed.kind === "external") {
        setCopyStatus("");
        setExternal(signed);
      }
    } catch {
      setMessage(ui.networkError);
    } finally {
      setBusy(null);
    }
  }

  async function copyAccessCode() {
    if (!external?.access_code) return;
    try {
      await navigator.clipboard.writeText(external.access_code);
      setCopyStatus(ui.copied);
    } catch {
      if (code.current) {
        const range = document.createRange();
        range.selectNodeContents(code.current);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
      setCopyStatus(ui.copyFailed);
    }
  }

  const states: Record<LibraryItem["download_state"], string> = {
    available: ui.available, project_delisted: ui.projectDelisted, release_disabled: ui.releaseDisabled, blocked: ui.blocked,
  };

  return (
    <div className="pt-6 sm:pt-10">
      <header className="mb-5 border-b border-ink-200 pb-4">
        <h1 className="page-title !text-[clamp(2rem,4.5vw,3.6rem)]">{t.navLibrary}</h1>
      </header>

      {message ? <p role="alert" className="mb-3 rounded-lg bg-ink-50 px-3 py-2 text-sm text-red-700">{message}</p> : null}
      {sessionStatus === "loading" || (sessionStatus === "authenticated" && status === "loading") ? (
        <div role="status" aria-busy="true"><span className="sr-only">{ui.loading}</span><div className="skeleton h-24" /></div>
      ) : sessionStatus === "unavailable" || status === "error" ? (
        <div className="design-state" role="alert">
          <p>{ui.networkError}</p>
          <button type="button" onClick={() => void (sessionStatus === "unavailable" ? refresh() : load())} className="ui-button mt-3">{ui.retry}</button>
        </div>
      ) : sessionStatus !== "authenticated" ? (
        <div className="design-state">
          <p>{ui.signInLibrary}</p>
          <Link href={loginPath} className="ui-button ui-primary mt-3">{t.signIn}</Link>
        </div>
      ) : items.length === 0 ? (
        <div className="design-state">
          <p>{ui.emptyLibrary}</p>
          <Link href={`/${locale}`} className="ui-button mt-3">{t.navDiscover}</Link>
        </div>
      ) : (
        <div className="divide-y divide-ink-200">
          {items.map(({ project, entitlement, download_state, artifacts }) => (
            <article key={entitlement.id} className="grid gap-4 py-5 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:gap-8">
              <div className="min-w-0">
                <h2 className="break-words text-xl font-semibold tracking-tight">
                  <Link href={`/${locale}/projects/${project.slug}`} className="hover:text-accent-600">{project.title}</Link>
                </h2>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  <span className="tag">{t.detail.scope[entitlement.scope] ?? entitlement.scope}</span>
                  <span className="tag">{states[download_state]}</span>
                </div>
                {entitlement.license ? (
                  <details className="mt-2 text-xs text-ink-600">
                    <summary className="min-h-8 cursor-pointer py-1.5">{ui.license} · {entitlement.license.name} v{entitlement.license.version}</summary>
                    <p className="whitespace-pre-wrap break-words">{entitlement.license.summary_md}</p>
                  </details>
                ) : null}
              </div>
              <ul className="divide-y divide-ink-200 rounded-xl border border-ink-200 bg-ink-50 px-3 sm:px-4">
                {artifacts.length === 0 ? <li className="py-4 text-sm text-ink-600">{ui.noFiles}</li> : artifacts.map((file) => (
                  <li key={file.id} className="flex flex-wrap items-center gap-2.5 py-3 sm:flex-nowrap">
                    <div className="min-w-0 flex-auto">
                      <p className="mono break-all text-[13px] font-medium">{file.filename}</p>
                      <p className="mt-1 flex flex-wrap gap-x-2 text-xs text-ink-600">
                        <span>{t.detail.delivery[file.kind] ?? file.kind}</span>
                        <span>{file.bytes == null ? ui.sizeUnknown : formatFileSize(file.bytes, locale)}</span>
                        <span className="mono" title={file.sha256 ?? undefined}>{file.sha256 ? `SHA-256 ${file.sha256.slice(0, 10)}…` : ui.checksumUnknown}</span>
                      </p>
                      {file.providers?.length ? (
                        <p className="mt-1.5 text-xs text-ink-600">{file.providers.map((provider) => providerLabel(locale, provider)).join(" · ")}</p>
                      ) : null}
                      {file.providers?.length > 1 ? <p className="mt-1 text-xs text-ink-600">{ui.automaticChannel}</p> : null}
                    </div>
                    <button type="button" onClick={(event) => download(file, event.currentTarget)} disabled={busy !== null}
                      aria-busy={busy === file.id} className="ui-button ui-primary ml-auto shrink-0">
                      {busy === file.id ? ui.loading : ui.getFile}
                    </button>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      )}

      <dialog ref={dialog} aria-labelledby="download-dialog-title" className="ui-dialog"
        onClose={() => { setExternal(undefined); setCopyStatus(""); downloadTrigger.current?.focus({ preventScroll: true }); }}
        onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}>
        {external ? (
          <>
            <div className="mb-3 flex items-center justify-between gap-3 border-b border-ink-200 pb-2">
              <h2 id="download-dialog-title" className="text-xl font-semibold tracking-tight">{ui.downloadInfo}</h2>
              <button type="button" aria-label={ui.close} onClick={() => dialog.current?.close()} className="ui-button !min-h-9 !px-3">×</button>
            </div>
            <p className="text-sm font-medium">{providerLabel(locale, external.provider)}</p>
            <p className="mono mt-1 break-all text-xs text-ink-600">{external.filename}</p>
            {external.note ? <p className="mt-3 whitespace-pre-wrap break-words text-sm text-ink-600">{external.note}</p> : null}
            {external.expires_at ? <p className="mt-2 text-xs text-ink-600">{ui.expires} · <time dateTime={external.expires_at}>{new Date(external.expires_at).toLocaleString(locale)}</time></p> : null}
            {external.access_code ? (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-ink-50 p-3">
                <div><span className="block text-xs text-ink-600">{ui.accessCode}</span><code ref={code} className="mono break-all text-xl font-semibold">{external.access_code}</code></div>
                <button type="button" className="ui-button" onClick={copyAccessCode}>{copyStatus === ui.copied ? ui.copied : ui.copyCode}</button>
                <span className="w-full text-xs text-ink-600" role="status">{copyStatus}</span>
              </div>
            ) : null}
            <a href={external.url} target="_blank" rel="noopener noreferrer" className="ui-button ui-primary mt-4 w-full">{ui.visitChannel} <span aria-hidden="true">↗</span></a>
          </>
        ) : null}
      </dialog>
    </div>
  );
}
