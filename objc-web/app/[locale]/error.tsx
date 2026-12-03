"use client";

import { usePathname } from "next/navigation";
import { getDict, uiCopy } from "@/lib/i18n";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const locale = usePathname().split("/")[1];
  return (
    <div className="design-state mt-8" role="alert">
      <h1 className="text-xl font-semibold">{getDict(locale).apiOffline}</h1>
      <button type="button" onClick={reset} className="ui-button mt-4">{uiCopy(locale).retry}</button>
    </div>
  );
}
