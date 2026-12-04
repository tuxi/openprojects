"use client";

import { usePathname } from "next/navigation";
import { LibraryHeading, LibrarySkeleton } from "@/components/LibraryStates";
import { uiCopy } from "@/lib/i18n";

export default function Loading() {
  const [, locale, section] = usePathname().split("/");
  const ui = uiCopy(locale);
  if (section === "library") {
    return <div className="pt-6 sm:pt-10"><LibraryHeading locale={locale} /><LibrarySkeleton locale={locale} /></div>;
  }
  if (section === "projects" || section === "preview") {
    return (
      <div className="pt-5 sm:pt-6" role="status" aria-busy="true">
        <span className="sr-only">{ui.loading}</span>
        <div aria-hidden="true">
          <div className="skeleton h-4 w-24" />
          <div className="skeleton mt-5 h-10 w-2/3 max-w-sm" />
          <div className="skeleton mt-3 h-4 w-3/4 max-w-md" />
          <div className="detail-grid mt-6">
            <div className="detail-media skeleton aspect-[5/3]" />
            <div className="detail-access skeleton min-h-40" />
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="py-9" role="status" aria-busy="true">
      <span className="sr-only">{ui.loading}</span>
      <div className="skeleton mb-8 h-12 w-2/5" aria-hidden="true" />
      <div className="project-results" aria-hidden="true">
        <div className="project-grid">
          {[0, 1, 2].map((index) => (
            <div key={index}>
              <div className="skeleton aspect-[5/3]" />
              <div className="skeleton mt-3 h-4 w-2/3" />
              <div className="skeleton mt-2 h-3 w-1/2" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
