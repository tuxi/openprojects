import type { ReactNode } from "react";
import { getDict, uiCopy } from "@/lib/i18n";

export function LibraryHeading({ locale }: { locale: string }) {
  return (
    <header className="mb-4 border-b border-ink-200 pb-4">
      <h1 className="text-[1.75rem] font-semibold leading-tight tracking-tight sm:text-4xl">{getDict(locale).navLibrary}</h1>
      <p className="mt-2 text-sm leading-6 text-ink-600">{uiCopy(locale).libraryIntro}</p>
    </header>
  );
}

export function LibrarySkeleton({ locale }: { locale: string }) {
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">{uiCopy(locale).loading}</span>
      {[0, 1].map((index) => (
        <div key={index} aria-hidden="true" className="grid gap-4 border-b border-ink-200 py-5 md:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] md:gap-8">
          <div className="self-start">
            <div className="skeleton h-5 w-40" />
            <div className="skeleton mt-3 h-3 w-28" />
          </div>
          <div className="skeleton h-16" />
        </div>
      ))}
    </div>
  );
}

export function LibraryState({ title, description, action, error }: {
  title: string;
  description?: string;
  action: ReactNode;
  error?: boolean;
}) {
  return (
    <div className="design-state">
      <div role={error ? "alert" : undefined}>
        <h2 className="text-base font-semibold">{title}</h2>
        {description ? <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-ink-600">{description}</p> : null}
      </div>
      <div className="mt-4">{action}</div>
    </div>
  );
}
