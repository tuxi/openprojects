"use client";

import { useCallback, useEffect, useState } from "react";

export type GalleryItem = {
  id: string;
  purpose: string;
  caption: string | null;
  width: number | null;
  height: number | null;
  release_id: string | null;
};

/**
 * 大图 + 缩略图条 + 全屏查看。
 * 用途角标始终显示在图上：真实运行截图和其他资料必须一眼可分辨，不能只靠图注。
 */
export function MediaGallery({
  items,
  purposeLabels,
  noMedia,
  versions,
  zoomLabel,
  previewToken,
}: {
  items: GalleryItem[];
  purposeLabels: Record<string, string>;
  noMedia: string;
  /** releaseID → 版本号；服务端组件不能传函数给客户端组件，只能传普通数据 */
  versions: Record<string, string>;
  zoomLabel: string;
  /** 草稿预览时媒体接口要带令牌，否则 404 */
  previewToken?: string;
}) {
  const src = (id: string) => `/api/v1/media/${id}${previewToken ? `?pv=${encodeURIComponent(previewToken)}` : ""}`;
  const [active, setActive] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const total = items.length;
  const index = Math.min(active, Math.max(total - 1, 0));

  const step = useCallback(
    (delta: number) => setActive((i) => Math.min(Math.max(i + delta, 0), Math.max(total - 1, 0))),
    [total],
  );

  useEffect(() => {
    if (!zoomed) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setZoomed(false);
      if (e.key === "ArrowRight") step(1);
      if (e.key === "ArrowLeft") step(-1);
    };
    window.addEventListener("keydown", onKey);
    // 全屏时锁滚动，避免背景跟着滑
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [zoomed, step]);

  if (total === 0) {
    return (
      <div className="border border-dashed border-ink-200 bg-white px-4 py-14 text-center text-[12px] text-ink-400">
        {noMedia}
      </div>
    );
  }

  const current = items[index];
  const purpose = purposeLabels[current.purpose] ?? current.purpose;
  const isLive = current.purpose === "live";

  return (
    <div className="flex flex-col gap-2">
      <figure className="border border-ink-200 bg-ink-100">
        <div className="relative">
          <button
            type="button"
            onClick={() => setZoomed(true)}
            className="block w-full cursor-zoom-in p-0"
            aria-label={zoomLabel}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src(current.id)}
              alt={current.caption ?? purpose}
              /* 技术说明/历史资料常是文字截图，cover 会裁掉内容；统一 contain，宁可留边 */
              className="aspect-[16/10] w-full bg-ink-50 object-contain"
            />
          </button>
          <span
            className={`pointer-events-none absolute left-2 top-2 px-1.5 py-0.5 text-[10px] leading-4 ${
              isLive ? "bg-white/95 text-ink-800" : "bg-ink-900/85 text-white"
            }`}
          >
            {purpose}
          </span>
          <span className="mono pointer-events-none absolute bottom-2 right-2 bg-ink-900/70 px-1.5 py-0.5 text-[10px] leading-4 text-white">
            {index + 1} / {total}
          </span>
        </div>
        <figcaption className="flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-ink-200 bg-white px-2 py-1.5 text-[11px] leading-5 text-ink-600">
          <span>{current.caption ?? purpose}</span>
          {current.release_id && versions[current.release_id] ? (
            <span className="mono text-ink-400">· v{versions[current.release_id]}</span>
          ) : null}
          <span className="ml-auto flex items-center gap-2 text-ink-300">
            {current.width && current.height ? (
              <span className="mono">
                {current.width}×{current.height}
              </span>
            ) : null}
            <button type="button" onClick={() => setZoomed(true)} className="underline hover:text-ink-900">
              {zoomLabel}
            </button>
          </span>
        </figcaption>
      </figure>

      {total > 1 ? (
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {items.map((m, i) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setActive(i)}
              aria-label={`${purposeLabels[m.purpose] ?? m.purpose} ${i + 1}`}
              title={purposeLabels[m.purpose] ?? m.purpose}
              className={`relative h-[44px] w-[70px] shrink-0 overflow-hidden border bg-ink-100 ${
                i === index ? "border-ink-900" : "border-ink-200 hover:border-ink-400"
              }`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={src(m.id)} alt="" className="h-full w-full object-cover" />
              <span className="mono absolute bottom-0 right-0 bg-ink-900/70 px-1 text-[9px] leading-3 text-white">
                {i + 1}
              </span>
              {m.purpose !== "live" ? (
                <span className="absolute left-0 top-0 h-1.5 w-1.5 bg-ink-900/80" />
              ) : null}
            </button>
          ))}
        </div>
      ) : null}

      {zoomed ? (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-ink-900/95 p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setZoomed(false)}
        >
          <div className="flex items-center gap-3 text-[11px] text-white/70">
            <span className="truncate">{current.caption ?? purpose}</span>
            <span className="mono ml-auto">
              {index + 1} / {total}
            </span>
            <button
              type="button"
              className="border border-white/30 px-2 py-0.5 text-white/80 hover:border-white hover:text-white"
              onClick={() => setZoomed(false)}
            >
              Esc
            </button>
          </div>
          <div className="relative flex flex-1 items-center justify-center" onClick={(e) => e.stopPropagation()}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src(current.id)}
              alt={current.caption ?? purpose}
              className="max-h-full max-w-full object-contain"
            />
            {total > 1 ? (
              <>
                <button
                  type="button"
                  onClick={() => step(-1)}
                  className="absolute left-2 top-1/2 -translate-y-1/2 border border-white/30 px-3 py-1 text-white/80 hover:border-white hover:text-white"
                  aria-label="prev"
                >
                  ←
                </button>
                <button
                  type="button"
                  onClick={() => step(1)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 border border-white/30 px-3 py-1 text-white/80 hover:border-white hover:text-white"
                  aria-label="next"
                >
                  →
                </button>
              </>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}
