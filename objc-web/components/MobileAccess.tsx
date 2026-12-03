"use client";

import { useEffect, useState } from "react";

export function MobileAccess({ targetId, label }: { targetId: string; label: string }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const target = document.getElementById(targetId);
    if (!target) return;
    if (window.location.hash === `#${targetId}`) {
      target.scrollIntoView({ block: "start" });
      target.focus({ preventScroll: true });
    }
    const threshold = 0.22;
    const observer = new IntersectionObserver(([entry]) => {
      setVisible(entry.intersectionRatio < threshold);
    }, { rootMargin: "0px 0px -64px", threshold });
    observer.observe(target);
    return () => observer.disconnect();
  }, [targetId]);

  if (!visible) return null;
  return (
    <div className="mobile-access-dock fixed inset-x-0 bottom-0 z-20 flex justify-end border-t border-ink-200 bg-white/95 px-4 pt-2 pb-[calc(.5rem+env(safe-area-inset-bottom))] lg:hidden">
      <a href={`#${targetId}`} className="ui-button ui-primary !min-h-11" onClick={(event) => {
        const target = document.getElementById(targetId);
        if (!target) return;
        event.preventDefault();
        target.scrollIntoView({ block: "start" });
        target.focus({ preventScroll: true });
      }}>
        {label} <span aria-hidden="true">→</span>
      </a>
    </div>
  );
}
