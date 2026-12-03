"use client";

import { useId, useRef, useState } from "react";
import type { Media } from "@/lib/api";
import { uiCopy } from "@/lib/i18n";

export function MediaGallery({
  items, purposeLabels, noMedia, versions, zoomLabel, previewToken, locale,
}: {
  items: Pick<Media, "id" | "purpose" | "caption" | "width" | "height" | "release_id">[];
  purposeLabels: Record<string, string>;
  noMedia: string;
  versions: Record<string, string>;
  zoomLabel: string;
  previewToken?: string;
  locale: string;
}) {
  const ui = uiCopy(locale);
  const [active, setActive] = useState(0);
  const dialog = useRef<HTMLDialogElement>(null);
  const anchor = useRef<HTMLButtonElement>(null);
  const title = useId();
  const total = items.length;
  if (total === 0) return <p className="design-state text-sm text-ink-600">{noMedia}</p>;

  const index = Math.min(active, total - 1);
  const current = items[index];
  const purpose = purposeLabels[current.purpose] ?? current.purpose;
  const caption = current.caption ?? purpose;
  const src = (id: string) => `/api/v1/media/${id}${previewToken ? `?pv=${encodeURIComponent(previewToken)}` : ""}`;
  function step(delta: number) { setActive((i) => Math.min(total - 1, Math.max(0, i + delta))); }

  return (
    <div className="min-w-0">
      <figure>
        <div className="relative">
          <button ref={anchor} type="button" onClick={() => dialog.current?.showModal()} aria-label={zoomLabel} aria-haspopup="dialog"
            className="block w-full cursor-zoom-in overflow-hidden rounded-[var(--media-radius)] bg-ink-50">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src(current.id)} alt={caption} className="aspect-[16/9] w-full object-contain" />
          </button>
          <span className="pointer-events-none absolute left-2 top-2 rounded bg-black/75 px-2 py-1 text-xs text-white">{purpose}</span>
          <span className="pointer-events-none absolute bottom-2 right-2 rounded bg-black/75 px-2 py-1 text-xs text-white">{zoomLabel}</span>
        </div>
        <figcaption className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-xs text-ink-600" aria-live="polite">
          <span>{caption}</span>
          {current.release_id && versions[current.release_id] ? <span className="mono">v{versions[current.release_id]}</span> : null}
          <span className="mono ml-auto">{current.width && current.height ? `${current.width}×${current.height} · ` : ""}{index + 1} / {total}</span>
        </figcaption>
      </figure>

      {total > 1 ? (
        <div className="mt-2 flex gap-1.5 overflow-x-auto px-1 py-1">
          {items.map((item, i) => (
            <button key={item.id} type="button" onClick={() => setActive(i)} aria-pressed={i === index}
              aria-label={`${purposeLabels[item.purpose] ?? item.purpose} ${i + 1}`}
              className="h-12 w-[73px] shrink-0 rounded-md border border-ink-200 p-0.5 hover:border-ink-400 aria-pressed:border-accent-600">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src(item.id)} loading="lazy" alt="" className="h-full w-full rounded object-cover" />
            </button>
          ))}
        </div>
      ) : null}

      <dialog ref={dialog} aria-labelledby={title} onClose={() => anchor.current?.focus({ preventScroll: true })}
        onClick={(event) => { if (event.target === event.currentTarget) dialog.current?.close(); }}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            step(event.key === "ArrowLeft" ? -1 : 1);
          }
        }}
        className="ui-dialog !w-[min(960px,calc(100%_-_20px))]">
        <div className="mb-3 flex items-center justify-between gap-3 border-b border-ink-200 pb-2">
          <h3 id={title} className="text-base font-semibold">{zoomLabel}</h3>
          <button type="button" aria-label={ui.close} onClick={() => dialog.current?.close()} className="ui-button !min-h-9 !px-3">×</button>
        </div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src(current.id)} alt={caption} className="max-h-[67vh] w-full rounded-lg bg-ink-50 object-contain" />
        <div className="mt-2 flex items-center justify-between gap-2">
          <button type="button" className="ui-button" disabled={index === 0} onClick={() => step(-1)}>{ui.previous}</button>
          <span className="mono text-xs" aria-live="polite">{index + 1} / {total}</span>
          <button type="button" className="ui-button" disabled={index === total - 1} onClick={() => step(1)}>{ui.next}</button>
        </div>
        <p className="mt-2 text-xs text-ink-600">{caption}</p>
      </dialog>
    </div>
  );
}
