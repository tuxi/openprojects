"use client";

import { useState } from "react";
import type { Release } from "@/lib/api";
import { formatFileSize } from "@/lib/format";
import { getDict, providerLabel, uiCopy } from "@/lib/i18n";

export function ReleaseFiles({ releases, locale }: {
  releases: Pick<Release, "id" | "version" | "artifacts" | "download_status">[];
  locale: string;
}) {
  const [selected, setSelected] = useState(releases[0]?.id ?? "");
  const release = releases.find((item) => item.id === selected) ?? releases[0];
  if (!release) return null;
  const d = getDict(locale).detail;
  const ui = uiCopy(locale);
  return (
    <div className="border-t border-ink-200 px-4 py-3">
      {releases.length > 1 ? (
        <label className="flex items-center justify-between gap-3 text-sm font-medium">
          {d.versionKey}
          <select value={release.id} onChange={(event) => setSelected(event.target.value)} className="mono min-h-11 max-w-[65%] rounded-md border border-ink-300 bg-white px-2 text-base sm:text-sm">
            {releases.map((item) => <option key={item.id} value={item.id}>v{item.version}</option>)}
          </select>
        </label>
      ) : (
        <p className="flex items-baseline justify-between gap-3 text-sm font-medium">
          {d.versionKey}<span className="mono break-all">v{release.version}</span>
        </p>
      )}
      <p className="mt-1 text-xs leading-5 text-ink-600">{ui.versionPreview}</p>
      <div aria-live="polite">
        {release.download_status === "disabled" ? <p className="mt-2 text-xs text-ink-600">{ui.releaseDisabled}</p> : null}
        {release.artifacts.length > 0 ? (
          <ul className="mt-2 divide-y divide-ink-200">
            {release.artifacts.map((file) => (
              <li key={file.id} className="py-2">
                <div className="flex items-baseline justify-between gap-2 text-xs">
                  <span className="mono min-w-0 break-all">{file.filename}</span>
                  <span className="shrink-0 text-ink-600">{file.bytes == null ? ui.sizeUnknown : formatFileSize(file.bytes, locale)}</span>
                </div>
                {file.providers.length > 0 ? <p className="mt-1 text-xs text-ink-600">{file.providers.map((provider) => providerLabel(locale, provider)).join(" · ")}</p> : null}
              </li>
            ))}
          </ul>
        ) : <p className="mt-2 text-xs text-ink-600">{ui.noFiles}</p>}
      </div>
    </div>
  );
}
