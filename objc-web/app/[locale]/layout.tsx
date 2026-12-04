import type { Metadata } from "next";
import { GlobalSearch } from "@/components/GlobalSearch";
import { Header } from "@/components/Header";
import { WebSession } from "@/components/WebSession";
import { getDict, uiCopy } from "@/lib/i18n";

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = getDict(locale);
  const title = `objc.com — ${t.brandHeadline}`;
  const description = `${t.brandTagline} ${t.brandSubtitle}`;

  return {
    title: { default: title, template: "%s · objc.com" },
    description,
    openGraph: { title, description, siteName: "objc.com" },
  };
}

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
      <WebSession>
        <GlobalSearch locale={locale}>
          <Header locale={locale} />
          <main className="site-wrap flex-1 pb-10">{children}</main>
        </GlobalSearch>
      </WebSession>
      <footer className="border-t border-ink-200 bg-white">
        <div className="site-wrap flex flex-wrap items-center gap-x-4 gap-y-2 py-5 text-[11px] text-ink-400">
          <span className="wordmark !text-lg text-ink-900">objc<span className="wordmark-dot">.</span>com</span>
          <span>{t.supportingSlogan}</span>
          <a href="mailto:code@objc.com" className="text-ink-600 hover:text-ink-900 hover:underline">{uiCopy(locale).contact}</a>
          <span className="sm:ml-auto">© 2026 objc.com</span>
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
