import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProjectDetailView } from "@/components/ProjectDetailView";
import { getPreview } from "@/lib/api";

export const dynamic = "force-dynamic";

// 预览页永远不进索引，也不进 sitemap —— 它是给管理员看的草稿
export const metadata: Metadata = {
  robots: { index: false, follow: false, nocache: true },
};

export default async function PreviewPage({
  params,
}: {
  params: Promise<{ locale: string; token: string }>;
}) {
  const { locale, token } = await params;
  const result = await getPreview(locale, token);
  if (!result) notFound();

  const banner = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border border-accent-500 bg-accent-50 px-3 py-2 text-[11.5px] leading-5 text-accent-600">
      <span className="font-medium">预览模式</span>
      <span className="text-ink-600">
        这是未发布的草稿，链接 30 分钟后失效；领取、下载等操作在预览态不可用。
      </span>
    </div>
  );

  return (
    <ProjectDetailView
      project={result.project}
      locale={locale}
      isFallback={result.isFallback} contentLocale={result.locale}
      banner={banner}
      previewToken={token}
    />
  );
}
