import Link from "next/link";
import type { ProjectSummary } from "@/lib/api";
import { lex, orderTags, uiCopy } from "@/lib/i18n";

function availabilityOf(project: ProjectSummary) {
  if (project.has_free_source) return "free";
  if (project.has_paid_source) return "paid";
  if (project.has_repo_link) return "open_source";
  if (project.has_demo) return "demo";
  return "showcase";
}

export function ProjectCard({ project, locale }: { project: ProjectSummary; locale: string }) {
  const l = lex(locale);
  const level = project.latest_release?.display_level ?? "L0";
  const form = project.forms[0] ? l.form[project.forms[0]] : "";
  const tech = orderTags(project.tags).slice(0, 2).map((tag) => tag.name).join(" · ");
  const purpose = project.cover_purpose;
  const caption = purpose && purpose !== "artwork" && purpose !== "live" ? l.purpose[purpose] : null;
  const titleId = `project-title-${project.id}`;

  return (
    <article className="flex min-w-0">
      <Link href={`/${locale}/projects/${project.slug}`} aria-labelledby={titleId}
        className="group flex min-w-0 flex-1 flex-col rounded-[10px]">
        <div className="relative aspect-[5/3] overflow-hidden rounded-[var(--media-radius)] bg-ink-100">
          {project.cover_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={project.cover_url} alt="" loading="lazy" className={`h-full w-full motion-safe:transition-transform motion-safe:group-hover:scale-[1.025] ${caption ? "object-contain" : "object-cover"}`} />
          ) : (
            <div className="flex h-full flex-col justify-end p-3 text-ink-400 sm:p-4">
              <span className="mono truncate text-xs">/{project.slug}</span>
              <span className="text-[11px]">{uiCopy(locale).noCover}</span>
            </div>
          )}
          {caption ? <span className="absolute bottom-2 left-2 rounded bg-black/75 px-1.5 py-0.5 text-[10px] text-white">{caption}</span> : null}
        </div>

        <div className="flex flex-1 flex-col pt-2 sm:pt-2.5">
          <div className="flex flex-wrap items-center justify-between gap-x-2 text-[11px] font-medium text-ink-600">
            <span>{form}</span>
            {level !== "L0" ? <span title={l.level[level] ?? level}>{l.levelShort[level] || level}</span> : null}
          </div>
          <h3 id={titleId} className="mt-0.5 line-clamp-2 break-words text-[15px] font-semibold leading-tight tracking-tight group-hover:text-accent-600 sm:text-xl">
            {project.title}
          </h3>
          {project.tagline ? <p className="mb-2 mt-1 line-clamp-2 break-words text-xs leading-relaxed text-ink-600 sm:text-[13px]">{project.tagline}</p> : null}
          <div className="mt-auto grid gap-0.5 border-t border-ink-200 pt-1.5 text-[10px] text-ink-400 sm:flex sm:flex-wrap sm:justify-between sm:gap-x-2 sm:text-[11px]">
            {tech ? <span className="break-words">{tech}</span> : null}
            <span className="font-semibold text-ink-900">{l.availabilityShort[availabilityOf(project)]}</span>
          </div>
          <div className="mt-1 flex flex-wrap justify-between gap-x-2 text-[10px] text-ink-400 sm:text-[11px]">
            <span>{l.maintenance[project.maintenance_status] ?? project.maintenance_status}</span>
            {project.latest_release ? <span className="mono">v{project.latest_release.version}</span> : null}
          </div>
        </div>
      </Link>
    </article>
  );
}
