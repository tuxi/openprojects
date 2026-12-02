import { Header } from "@/components/Header";
import { getDict } from "@/lib/i18n";

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const t = getDict(locale);

  return (
    <div lang={locale} className="flex min-h-screen flex-col">
      <Header locale={locale} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">{children}</main>
      <footer className="border-t border-ink-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-6 py-5 text-[11px] text-ink-400">
          <span className="mono">objc.com</span>
          <span>{t.slogan}</span>
          <span className="ml-auto">© 2026 objc.com</span>
          <a
            href="https://beian.miit.gov.cn/"
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-ink-600 hover:underline"
          >
            {t.icpLicense}
          </a>
        </div>
      </footer>
    </div>
  );
}
