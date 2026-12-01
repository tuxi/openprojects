import Link from "next/link";
import type { ProjectSummary } from "@/lib/api";
import { lex, orderTags } from "@/lib/i18n";

const MAINT_DOT: Record<string, string> = {
  active: "bg-accent-500",
  low_activity: "bg-ink-400",
  unmaintained: "bg-ink-300",
  archived: "bg-ink-200",
  unknown: "bg-ink-200",
};

function availabilityOf(p: ProjectSummary): string {
  if (p.has_paid_source && !p.has_free_source) return "paid";
  if (p.has_free_source) return "free";
  if (p.has_repo_link) return "open_source";
  if (p.has_demo) return "demo";
  return "showcase";
}

function Cover({ project, locale }: { project: ProjectSummary; locale: string }) {
  const l = lex(locale);
  const purpose = project.cover_purpose;
  const badge = purpose && purpose !== "artwork" && purpose !== "live" ? l.purpose[purpose] : null;

  return (
    <>
      {project.cover_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={project.cover_url}
          alt={project.title}
          loading="lazy"
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex h-full w-full flex-col justify-between bg-ink-100 p-1.5">
          <span className="mono text-[9px] uppercase tracking-[0.14em] text-ink-300">
            {project.forms[0] ?? "project"}
          </span>
          <span className="mono truncate text-[10px] text-ink-400">/{project.slug}</span>
        </div>
      )}
      {badge ? (
        <span className="absolute bottom-1 left-1 bg-ink-900/80 px-1 py-[1px] text-[9px] leading-[13px] text-white">
          {badge}
        </span>
      ) : null}
    </>
  );
}

export function ProjectCard({ project, locale }: { project: ProjectSummary; locale: string }) {
  const l = lex(locale);
  const level = project.latest_release?.display_level ?? "L0";
  const availability = availabilityOf(project);
  const form = project.forms[0] ? l.form[project.forms[0]] : "";
  const tags = orderTags(project.tags).slice(0, 2);

  return (
    <Link
      href={`/${locale}/projects/${project.slug}`}
      className="group flex flex-col border border-ink-200 bg-white transition-colors hover:border-ink-900"
    >
      <div className="relative aspect-[16/10] overflow-hidden border-b border-ink-200 bg-ink-100">
        <Cover project={project} locale={locale} />
        {form ? (
          <span className="absolute left-1 top-1 bg-white/95 px-1 py-[1px] text-[9px] leading-[13px] text-ink-800">
            {form}
          </span>
        ) : null}
        {/* 未验证不挂角标：没有标记就是没有验证，避免每张卡都重复一个灰点 */}
        {level !== "L0" ? (
          <span
            className="absolute right-1 top-1 bg-ink-900/85 px-1 py-[1px] text-[9px] leading-[13px] text-white"
            title={l.level[level] ?? level}
          >
            {l.levelShort[level] || level}
          </span>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col p-2">
        <div className="flex items-start gap-1.5">
          <h3 className="line-clamp-1 flex-1 text-[12.5px] font-medium leading-[17px] text-ink-900 group-hover:text-accent-600">
            {project.title}
          </h3>
          <span className="shrink-0 text-[11px] font-semibold leading-[17px] text-ink-900">
            {l.availabilityShort[availability]}
          </span>
        </div>

        <p className="mt-0.5 line-clamp-2 min-h-[28px] text-[11px] leading-[14px] text-ink-600">
          {project.tagline || "—"}
        </p>

        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          {tags.map((tag) => (
            <span
              key={tag.id}
              className="border border-ink-200 px-1 py-[1px] text-[9.5px] leading-[13px] text-ink-600"
            >
              {tag.name}
            </span>
          ))}
          {project.tags.length > 2 ? (
            <span className="text-[9.5px] leading-[13px] text-ink-300">+{project.tags.length - 2}</span>
          ) : null}
        </div>

        <div className="mt-auto flex items-center gap-1 border-t border-ink-100 pt-1 text-[9.5px] leading-[13px] text-ink-400">
          <span className={`h-1.5 w-1.5 shrink-0 ${MAINT_DOT[project.maintenance_status] ?? "bg-ink-200"}`} />
          <span className="truncate">
            {l.maintenance[project.maintenance_status] ?? project.maintenance_status}
          </span>
          {project.latest_release ? (
            <span className="mono ml-auto shrink-0">v{project.latest_release.version}</span>
          ) : null}
        </div>
      </div>
    </Link>
  );
}
