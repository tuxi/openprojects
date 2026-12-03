import Link from "next/link";
import type { Tag } from "@/lib/api";
import { getDict, lex, uiCopy } from "@/lib/i18n";

export type ParamMap = Record<string, string[]>;

export function toParamMap(sp: Record<string, string | string[] | undefined>): ParamMap {
  const out: ParamMap = {};
  for (const [k, v] of Object.entries(sp)) {
    if (v === undefined) continue;
    out[k] = Array.isArray(v) ? v : [v];
  }
  return out;
}

export const filterKeys = ["platform", "language", "framework", "form", "availability", "maintenance", "maturity", "build", "updated"] as const;

export function clearFiltersHref(locale: string, params: ParamMap) {
  const filterParams = new Set<string>(["page", ...filterKeys]);
  const qs = new URLSearchParams();
  for (const [key, values] of Object.entries(params)) {
    if (!filterParams.has(key)) values.forEach(value => qs.append(key, value));
  }
  return qs.size ? `/${locale}?${qs}` : `/${locale}`;
}

export function hrefWith(locale: string, params: ParamMap, key: string, value: string | null): string {
  const qs = new URLSearchParams();
  const add = (k: string, vals: string[]) => vals.forEach((v) => qs.append(k, v));

  for (const [k, vals] of Object.entries(params)) {
    if (k === key || k === "page") continue;
    add(k, vals);
  }
  if (key === "updated") {
    if (value) qs.set("updated", value);
  } else if (value) {
    const current = params[key] ?? [];
    const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
    add(key, next);
  }
  const s = qs.toString();
  return `/${locale}${s ? `?${s}` : ""}`;
}

function Section({
  title,
  children,
  defaultOpen = true,
}: {
  title: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <details open={defaultOpen} className="border-t border-ink-200 py-2">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-xs font-semibold text-ink-600 hover:text-ink-900 md2:min-h-8">
        {title}
        <span aria-hidden="true" className="text-ink-500">⌄</span>
      </summary>
      <div className="mt-1 flex flex-col gap-px">{children}</div>
    </details>
  );
}

function Option({ href, label, checked }: { href: string; label: string; checked: boolean }) {
  return (
    <Link
      href={href}
      scroll={false}
      aria-current={checked ? "true" : undefined}
      className={`group flex items-center min-h-11 gap-2 md2:min-h-9 rounded px-0.5 py-1 text-[13px] leading-5 ${
        checked ? "text-ink-900" : "text-ink-600 hover:text-ink-900"
      }`}
    >
      <span
        aria-hidden="true"
        className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-sm border text-[10px] leading-none ${
          checked ? "border-accent-600 bg-accent-600 text-white" : "border-ink-300 bg-white"
        }`}
      >
        {checked ? "✓" : ""}
      </span>
      <span className="min-w-0 break-words">{label}</span>
    </Link>
  );
}

export function FilterPanel({
  locale,
  tags,
  params,
  variant = "sidebar",
}: {
  locale: string;
  tags: Tag[];
  params: ParamMap;
  /** sheet = 窄屏顶部抽屉，分区横排铺开，避免一长列滚动 */
  variant?: "sidebar" | "sheet";
}) {
  const t = getDict(locale);
  const l = lex(locale);
  const active = (key: string) => params[key] ?? [];

  const byKind = (kind: string) => tags.filter((tag) => tag.kind === kind);
  const platform = byKind("platform");
  const language = byKind("language");
  const framework = byKind("framework");

  const forms = ["gui_app", "game", "cli", "server", "library", "template", "historical", "unfinished"];
  const availability = ["free", "paid", "open_source", "demo"];
  const maintenance = ["active", "low_activity", "unmaintained", "archived", "unknown"];
  const build = ["passing", "failing", "unknown"];

  const clearHref = clearFiltersHref(locale, params);
  const hasAny = filterKeys.some(key => active(key).length > 0);
  const ui = uiCopy(locale);

  return (
    <div className={variant === "sheet" ? "px-3 py-1" : "pr-4"}>
      {variant === "sidebar" ? (
        <div className="flex items-center justify-between min-h-10 pb-2">
          <span className="text-sm font-semibold text-ink-900">{t.filters}</span>
          {hasAny ? (
            <a href={`${clearHref}#discover-results`} className="inline-flex min-h-9 items-center text-xs text-ink-600 underline hover:text-ink-900">
              {ui.clearFilters}
            </a>
          ) : null}
        </div>
      ) : hasAny ? (
        <div className="flex justify-end border-b border-ink-100 py-1">
          <a href={`${clearHref}#discover-results`} className="inline-flex min-h-9 items-center text-xs text-ink-600 underline hover:text-ink-900">
            {ui.clearFilters}
          </a>
        </div>
      ) : null}

      <div
        className={
          variant === "sheet"
            ? "grid grid-cols-2 gap-x-4 sm:grid-cols-3"
            : "flex flex-col"
        }
      >
        {platform.length > 0 ? (
          <Section title={t.groups.platform} defaultOpen={variant === "sidebar" || active("platform").length > 0}>
            {platform.map((tag) => (
              <Option
                key={tag.slug}
                href={hrefWith(locale, params, "platform", tag.slug)}
                label={tag.name}
                checked={active("platform").includes(tag.slug)}
              />
            ))}
          </Section>
        ) : null}

        {language.length > 0 ? (
          <Section title={t.groups.language} defaultOpen={variant === "sidebar" || active("language").length > 0}>
            {language.map((tag) => (
              <Option
                key={tag.slug}
                href={hrefWith(locale, params, "language", tag.slug)}
                label={tag.name}
                checked={active("language").includes(tag.slug)}
              />
            ))}
          </Section>
        ) : null}

        {framework.length > 0 ? (
          <Section title={t.groups.framework} defaultOpen={active("framework").length > 0}>
            {framework.map((tag) => (
              <Option
                key={tag.slug}
                href={hrefWith(locale, params, "framework", tag.slug)}
                label={tag.name}
                checked={active("framework").includes(tag.slug)}
              />
            ))}
          </Section>
        ) : null}

        <Section title={t.groups.availability} defaultOpen={variant === "sidebar" || active("availability").length > 0}>
          {availability.map((k) => (
            <Option
              key={k}
              href={hrefWith(locale, params, "availability", k)}
              label={l.availability[k]}
              checked={active("availability").includes(k)}
            />
          ))}
        </Section>

        <Section title={t.groups.form} defaultOpen={active("form").length > 0}>
          {forms.map((k) => (
            <Option
              key={k}
              href={hrefWith(locale, params, "form", k)}
              label={l.form[k]}
              checked={active("form").includes(k)}
            />
          ))}
        </Section>

        <Section title={t.groups.maintenance} defaultOpen={active("maintenance").length > 0}>
          {maintenance.map((k) => (
            <Option
              key={k}
              href={hrefWith(locale, params, "maintenance", k)}
              label={l.maintenance[k]}
              checked={active("maintenance").includes(k)}
            />
          ))}
        </Section>

        <Section title={t.groups.build} defaultOpen={active("build").length > 0}>
          {build.map((k) => (
            <Option
              key={k}
              href={hrefWith(locale, params, "build", k)}
              label={l.build[k]}
              checked={active("build").includes(k)}
            />
          ))}
        </Section>

        <Section title={t.groups.updated} defaultOpen={active("updated").length > 0}>
          {[
            { v: "30", label: t.updatedWithin.d30 },
            { v: "365", label: t.updatedWithin.d365 },
          ].map((o) => (
            <Option
              key={o.v}
              href={hrefWith(locale, params, "updated", active("updated").includes(o.v) ? null : o.v)}
              label={o.label}
              checked={active("updated").includes(o.v)}
            />
          ))}
        </Section>
      </div>
    </div>
  );
}
