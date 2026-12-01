import Link from "next/link";
import { getDict } from "@/lib/i18n";

export function Header({ locale }: { locale: string }) {
  const t = getDict(locale);
  return (
    <header className="border-b border-ink-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-6 py-3">
        <Link href={`/${locale}`} className="flex items-baseline gap-2">
          <span className="text-[15px] font-medium tracking-tight text-ink-900">
            objc<span className="text-ink-400">.com</span>
          </span>
          <span className="hidden text-[10px] uppercase tracking-[0.18em] text-ink-400 sm:inline">
            {t.brandTagline}
          </span>
        </Link>

        <form action={`/${locale}`} className="order-3 w-full sm:order-none sm:ml-4 sm:w-72">
          <div className="flex items-center border border-ink-200 bg-ink-50 px-2">
            <span className="mono text-[11px] text-ink-400">/</span>
            <input
              name="q"
              placeholder={t.searchPlaceholder}
              className="w-full bg-transparent px-2 py-1.5 text-[13px] outline-none placeholder:text-ink-400"
            />
          </div>
        </form>

        <nav className="ml-auto flex items-center gap-4 text-[13px] text-ink-600">
          <Link href={`/${locale}`} className="hover:text-ink-900">
            {t.navDiscover}
          </Link>
          <Link href={`/${locale}/library`} className="hover:text-ink-900">
            {t.navLibrary}
          </Link>
          <Link href={`/${locale}/login`} className="hover:text-ink-900">
            {t.signIn}
          </Link>
          <Link
            href={locale === "en" ? "/zh-Hans" : "/en"}
            className="mono border border-ink-200 px-1.5 py-0.5 text-[11px] text-ink-400 hover:text-ink-900"
          >
            {locale === "en" ? "中文" : "EN"}
          </Link>
        </nav>
      </div>
    </header>
  );
}
