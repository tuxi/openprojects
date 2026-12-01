import Link from "next/link";
import { FilterPanel, toParamMap, type ParamMap } from "@/components/FilterPanel";
import { ProjectCard } from "@/components/ProjectCard";
import { listCategories, listProjects, listTags } from "@/lib/api";
import { getDict } from "@/lib/i18n";

export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;

function withParam(locale: string, params: ParamMap, patch: Record<string, string | null>): string {
  const qs = new URLSearchParams();
  for (const [k, vals] of Object.entries(params)) {
    if (k in patch || k === "page") continue;
    vals.forEach((v) => qs.append(k, v));
  }
  for (const [k, v] of Object.entries(patch)) {
    if (v) qs.set(k, v);
  }
  const s = qs.toString();
  return `/${locale}${s ? `?${s}` : ""}`;
}

export default async function DiscoverPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Search>;
}) {
  const { locale } = await params;
  const sp = await searchParams;
  const pm = toParamMap(sp);
  const t = getDict(locale);

  const [{ items, total }, categories, tags] = await Promise.all([
    listProjects({
      locale,
      q: pm.q?.[0],
      category: pm.category?.[0],
      platform: pm.platform,
      language: pm.language,
      framework: pm.framework,
      form: pm.form,
      availability: pm.availability,
      maintenance: pm.maintenance,
      maturity: pm.maturity,
      build: pm.build,
      updated: pm.updated?.[0],
      sort: pm.sort?.[0],
    }),
    listCategories(locale),
    listTags(locale),
  ]);

  const sort = pm.sort?.[0] ?? "";
  const FILTER_KEYS = ["platform", "language", "framework", "form", "availability", "maintenance", "maturity", "build", "updated"];
  const activeCount = FILTER_KEYS.reduce((n, k) => n + (pm[k]?.length ?? 0), 0);

  return (
    <div className="flex flex-col gap-5">
      <section className="border-b border-ink-200 pb-4">
        <h1 className="text-[24px] font-medium leading-tight tracking-tight text-ink-900">{t.slogan}</h1>
        <p className="mt-1 text-[12px] leading-5 text-ink-600">{t.sloganSub}</p>
      </section>

      <nav className="-mb-1 flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-ink-200 pb-2 text-[12px]">
        <Link
          href={withParam(locale, pm, { category: null })}
          className={!pm.category ? "text-ink-900 underline underline-offset-4" : "text-ink-500 hover:text-ink-900"}
        >
          {t.allProjects}
        </Link>
        {categories.map((c) => (
          <Link
            key={c.id}
            href={withParam(locale, pm, { category: c.slug })}
            className={
              pm.category?.[0] === c.slug
                ? "text-ink-900 underline underline-offset-4"
                : "text-ink-500 hover:text-ink-900"
            }
          >
            {c.name}
          </Link>
        ))}
      </nav>

      {/* 筛选栏从 860 起固定左侧；1024 起 4 列，1024 以下保持 3 列 */}
      <div className="grid gap-4 md2:grid-cols-[168px_minmax(0,1fr)]">
        <aside className="hidden md2:block">
          <div className="sticky top-4">
            <FilterPanel locale={locale} tags={tags} params={pm} />
          </div>
        </aside>

        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <details className="w-full border border-ink-200 bg-white md2:hidden">
              <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-[12px] text-ink-900">
                {t.filters}
                {activeCount > 0 ? (
                  <span className="bg-ink-900 px-1 text-[10px] leading-4 text-white">{activeCount}</span>
                ) : null}
                <span className="ml-auto text-[11px] text-ink-400">⌄</span>
              </summary>
              <div className="border-t border-ink-200">
                <FilterPanel locale={locale} tags={tags} params={pm} variant="sheet" />
              </div>
            </details>

            <span className="text-[11px] text-ink-500">{t.projectUnit(total)}</span>

            <span className="ml-auto flex items-center gap-2 text-[11px] text-ink-400">
              <span>{t.sortLabel}</span>
              <Link
                href={withParam(locale, pm, { sort: null })}
                className={!sort ? "text-ink-900 underline" : "hover:text-ink-900"}
              >
                {t.sortLatest}
              </Link>
              <Link
                href={withParam(locale, pm, { sort: "featured" })}
                className={sort === "featured" ? "text-ink-900 underline" : "hover:text-ink-900"}
              >
                {t.sortFeatured}
              </Link>
            </span>
          </div>

          {pm.q?.[0] ? (
            <div className="flex items-center gap-2 text-[11px] text-ink-500">
              <span className="mono">“{pm.q[0]}”</span>
              <Link href={withParam(locale, pm, { q: null })} className="underline">
                {t.clear}
              </Link>
            </div>
          ) : null}

          {items.length === 0 ? (
            <div className="border border-dashed border-ink-200 bg-white px-6 py-16 text-center">
              <p className="text-[13px] font-medium text-ink-900">{t.emptyTitle}</p>
              <p className="mt-1 text-[12px] text-ink-400">{t.emptyBody}</p>
              <Link href={`/${locale}`} className="mt-4 inline-block text-[11px] text-ink-600 underline">
                {t.reset}
              </Link>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
              {items.map((p) => (
                <ProjectCard key={p.id} project={p} locale={locale} />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
