import Link from "next/link";
import { EditSearch, MobileFilters } from "@/components/DiscoverActions";
import { DiscoverSearch } from "@/components/DiscoverSearch";
import { clearFiltersHref, filterKeys, FilterPanel, hrefWith, toParamMap, type ParamMap } from "@/components/FilterPanel";
import { ProjectCard } from "@/components/ProjectCard";
import { listCategories, listProjects, listTags } from "@/lib/api";
import { getDict, lex, uiCopy } from "@/lib/i18n";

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

  const [{ items, total, unavailable, isFallback }, categories, tags] = await Promise.all([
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

  const ui = uiCopy(locale);
  const l = lex(locale);
  const sort = pm.sort?.[0] ?? "";
  const labels: Record<(typeof filterKeys)[number], Record<string, string>> = {
    platform: {}, language: {}, framework: {}, form: l.form, availability: l.availability,
    maintenance: l.maintenance, maturity: l.maturity, build: l.build,
    updated: { "30": t.updatedWithin.d30, "365": t.updatedWithin.d365 },
  };
  for (const tag of tags) {
    if (tag.kind === "platform" || tag.kind === "language" || tag.kind === "framework") labels[tag.kind][tag.slug] = tag.name;
  }
  const selected = filterKeys.flatMap((key) => (pm[key] ?? []).map((value) => ({
    key: `${key}:${value}`, label: labels[key][value] ?? value,
    href: hrefWith(locale, pm, key, key === "updated" ? null : value),
  })));
  // Use titles actually returned by the catalog as examples, within the current category.
  const examples = !unavailable && items.length === 0 && pm.q?.[0] && selected.length === 0
    ? (await listProjects({ locale, category: pm.category?.[0], sort: pm.sort?.[0] })).items.slice(0, 3)
    : [];

  const tabs = [{ slug: "", name: t.allProjects }, ...categories];
  const sortOptions = [{ value: "", name: t.sortLatest }, { value: "featured", name: t.sortFeatured }];

  return (
    <>
      <section className="grid gap-4 py-6 md:grid-cols-[minmax(0,1fr)_minmax(300px,36%)] md:items-center md:gap-8 md:py-11">
        <div>
          <h1 className="discover-title">
            {t.slogan.slice(0, -1)}<span className="text-accent-600">{t.slogan.slice(-1)}</span>
          </h1>
          <p className="mt-2 max-w-[47ch] text-sm leading-relaxed text-ink-600 md:text-base">{t.brandTagline}</p>
        </div>
        <DiscoverSearch locale={locale} params={pm} />
      </section>

      <section aria-labelledby="discover-heading">
        <div className="border-b border-ink-200 md:flex md:min-h-12 md:items-center md:justify-between md:gap-4">
          <h2 id="discover-heading" className="shrink-0 text-xl font-semibold tracking-tight md:text-[22px]">{ui.explore}</h2>
          <nav aria-label={t.allProjects} className="flex min-w-0 gap-4 overflow-x-auto text-[13px] md:gap-5">
            {tabs.map((tab) => {
              const active = (pm.category?.[0] ?? "") === tab.slug;
              return (
                <Link key={tab.slug} href={withParam(locale, pm, { category: tab.slug || null })} scroll={false}
                  aria-current={active ? "page" : undefined}
                  className="shrink-0 border-b-2 border-transparent px-0.5 py-3 text-ink-600 hover:text-ink-900 aria-[current=page]:border-accent-600 aria-[current=page]:font-semibold aria-[current=page]:text-ink-900">
                  {tab.name}
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="grid gap-3 pt-3 md2:grid-cols-[179px_minmax(0,1fr)] md2:gap-7 md2:pt-4">
          <aside className="hidden border-r border-ink-200 md2:block">
            <FilterPanel locale={locale} tags={tags} params={pm} />
          </aside>

          <div className="project-results">
            <MobileFilters locale={locale} activeCount={selected.length}>
              <FilterPanel locale={locale} tags={tags} params={pm} variant="sheet" />
            </MobileFilters>

            <div id="discover-results" tabIndex={-1} className="mb-3 flex min-h-9 flex-wrap items-center justify-between gap-2 text-[13px] text-ink-600">
              <span role="status">{unavailable ? "" : t.projectUnit(total)}</span>
              <div className="flex items-center gap-2">
                <span>{t.sortLabel}</span>
                <div className="flex rounded-lg border border-ink-200 p-0.5">
                  {sortOptions.map((option) => (
                    <Link key={option.value} href={withParam(locale, pm, { sort: option.value || null })} scroll={false}
                      aria-current={sort === option.value ? "page" : undefined}
                      className="rounded-md px-2 py-1 hover:bg-ink-50 aria-[current=page]:bg-ink-100 aria-[current=page]:font-semibold aria-[current=page]:text-ink-900">
                      {option.name}
                    </Link>
                  ))}
                </div>
              </div>
            </div>
            {pm.q?.[0] || selected.length > 0 ? (
              <div className="mb-3 flex flex-wrap gap-2">
                {(pm.q?.[0] ? [{ key: "q", label: pm.q[0], href: withParam(locale, pm, { q: null }) }, ...selected] : selected).map((filter) => (
                  <Link key={filter.key} href={filter.href} scroll={false} aria-label={`${ui.remove} ${filter.label}`}
                    className="max-w-full break-all rounded-md bg-accent-50 px-2 py-1 text-xs font-medium text-accent-600 hover:bg-accent-100">
                    {filter.label} <span aria-hidden="true">×</span>
                  </Link>
                ))}
              </div>
            ) : null}

            {isFallback ? <p className="mb-3 rounded-md bg-ink-50 p-2 text-xs text-ink-600">{t.languageNotice}</p> : null}
            {unavailable ? (
              <div className="design-state" role="alert">
                <h3 className="text-lg font-semibold">{t.apiOffline}</h3>
                <a href={withParam(locale, pm, {})} className="ui-button mt-4">{ui.retry}</a>
              </div>
            ) : items.length === 0 ? (
              <div className="design-state">
                <h3 className="text-lg font-semibold">{t.emptyTitle}</h3>
                <p className="mt-2 text-sm text-ink-600">{t.emptyBody}</p>
                <div className="mt-4 flex flex-wrap justify-center gap-2">
                  <EditSearch label={ui.editSearch} />
                  {selected.length > 0 ? <a href={`${clearFiltersHref(locale, pm)}#discover-results`} className="ui-button">{ui.clearFilters}</a> : null}
                </div>
                {examples.length > 0 ? (
                  <div className="mt-4">
                    <p className="text-xs text-ink-600">{ui.searchExamples}</p>
                    <ul className="mt-1 flex flex-wrap justify-center gap-x-4">
                      {examples.map(project => (
                        <li key={project.id}>
                          <a className="inline-flex min-h-11 items-center text-sm text-accent-600 underline-offset-2 hover:underline"
                            href={withParam(locale, pm, { q: project.title })}>{project.title}</a>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="project-grid">
                {items.map((p) => <ProjectCard key={p.id} project={p} locale={locale} />)}
              </div>
            )}
          </div>
        </div>
      </section>
    </>
  );
}
