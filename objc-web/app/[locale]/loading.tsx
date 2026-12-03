"use client";

import { usePathname } from "next/navigation";
import { uiCopy } from "@/lib/i18n";

export default function Loading() {
  const ui = uiCopy(usePathname().split("/")[1]);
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
