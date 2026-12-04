import Link from "next/link";
import { ClaimButton } from "@/components/ClaimButton";
import { MediaGallery } from "@/components/MediaGallery";
import { MobileAccess } from "@/components/MobileAccess";
import { ReleaseFiles } from "@/components/ReleaseFiles";
import { formatFileSize } from "@/lib/format";
import type { Offer, ProjectDetail, Release } from "@/lib/api";
import { getDict, lex, orderTags, providerLabel, uiCopy } from "@/lib/i18n";

const fmtDate = (d?: string | null) => (d ? d.slice(0, 10) : "—");

const CURRENCY: Record<string, string> = { CNY: "¥", USD: "$", EUR: "€", JPY: "¥" };

function priceText(o: Offer, d: ReturnType<typeof getDict>["detail"]): string {
  if (o.access_policy === "purchase") {
    const p = o.prices[0];
    if (!p) return "—";
    return `${CURRENCY[p.currency] ?? p.currency + " "}${(p.amount_minor / 100).toFixed(0)}`;
  }
  return o.access_policy === "login" ? d.priceLogin : d.pricePublic;
}

const PURPOSE_RANK: Record<string, number> = { live: 0, historical: 1, technical: 2, concept: 3, artwork: 4 };

/**
 * 项目详情的唯一渲染实现：线上详情页与 Admin 草稿预览共用。
 * 预览走 /[locale]/preview/[token]（iframe 嵌在编辑器里），因此这里的样式改动会同时生效。
 */
export function ProjectDetailView({
  project,
  locale,
  isFallback,
  contentLocale,
  banner,
  previewToken,
}: {
  project: ProjectDetail;
  locale: string;
  isFallback: boolean;
  contentLocale: string;
  /** 预览态在标题上方插一条提示，线上不传 */
  banner?: React.ReactNode;
  /** 草稿预览令牌：媒体走带令牌的地址，领取按钮禁用 */
  previewToken?: string;
}) {
  const t = getDict(locale);
  const l = lex(locale);
  const d = t.detail;

  const gallery = [...project.media]
    .filter((m) => m.purpose !== "artwork")
    .sort((a, b) => (PURPOSE_RANK[a.purpose] ?? 9) - (PURPOSE_RANK[b.purpose] ?? 9));
  const items = gallery.length > 0 ? gallery : project.media.slice(0, 1);
  const versions: Record<string, string> = {};
  for (const r of project.releases) versions[r.id] = r.version;

  const latest = project.releases[0];
  const ui = uiCopy(locale);
  const demoOffers = project.offers.filter(offer => offer.delivery_type === "demo");
  const externalDemo = demoOffers.find(offer => {
    if (offer.access_policy !== "public" || !offer.external_url || !URL.canParse(offer.external_url)) return false;
    return ["https:", "http:"].includes(new URL(offer.external_url).protocol);
  });
  const packageDemo = demoOffers.some(offer => offer.access_policy === "login" && offer.artifact_count > 0);
  const demoAvailable = !previewToken && !project.download_blocked;
  const demoNote = demoAvailable
    ? externalDemo ? null : packageDemo ? ui.demoSignIn : ui.noDemo
    : ui.demoBlocked;
  const showMobileAccess = !previewToken && !project.download_blocked && project.offers.some((o) => o.access_policy === "login" || (o.access_policy === "public" && o.external_url));
  const hasOutcomeNotes = [project.what_works_md, project.not_implemented_md, project.known_issues_md, project.completion_note_md].some(note => note?.trim());
  const toolTags = orderTags(project.tags);
  // 首屏只回答「是什么平台上的东西」，语言/框架留给技术规格
  const platforms = toolTags.filter((tag) => tag.kind === "platform").map((tag) => tag.name);
  const forms = project.forms.map((f) => l.form[f] ?? f);
  const hasHistorical = project.media.some((m) => m.purpose === "historical");
  const oldest = project.releases[project.releases.length - 1];
  const envText = Object.entries(oldest?.toolchain ?? {})
    .map(([k, v]) => `${k} ${v}`)
    .join(" · ");

  // 提示条按事实生成，没有的事实不编（原环境没记录就写没记录）
  const notices: { label: string; text: string }[] = [];
  if (project.maintenance_status === "unmaintained" || project.maintenance_status === "archived") {
    notices.push({
      label: d.unmaintained,
      text: `${
        latest?.released_at ? `${ui.noticesLastUpdated} ${fmtDate(latest.released_at)} · ` : ""
      }${ui.noticesOutdated}`,
    });
  }
  if (hasHistorical && project.forms.includes("historical")) {
    notices.push({
      label: d.historicalNote,
      text: envText
        ? `${ui.noticesHistoricalEnv} ${envText} · ${ui.noticesHistoricalBuild}`
        : ui.noticesHistoricalUnknown,
    });
  }
  if (project.download_blocked) {
    notices.push({ label: d.blocked, text: project.download_blocked_reason ?? ui.noticesBlocked });
  }

  return (
    <article className="pt-5 sm:pt-6">
      {banner}
      <nav className="mb-4 flex flex-wrap items-center gap-2 text-[13px] font-medium text-ink-600">
        <Link href={`/${locale}`} className="hover:text-ink-900">
          ← {t.back}
        </Link>
        {project.category ? (
          <>
            <span className="text-ink-200">/</span>
            <Link href={`/${locale}?category=${project.category.slug}`} className="hover:text-ink-900">
              {project.category.name}
            </Link>
          </>
        ) : null}
      </nav>

      <header className="border-b border-ink-200 pb-5 sm:pb-6">
        {isFallback ? (
          <p className="mb-2 border-l-2 border-ink-300 bg-white px-3 py-1.5 text-[11.5px] leading-5 text-ink-500">
            {t.languageNotice}
          </p>
        ) : null}
        <h1 className="page-title" lang={contentLocale}>{project.title}</h1>
        {project.tagline ? (
          <p lang={contentLocale} className="mt-2 max-w-3xl text-sm leading-6 text-ink-600 sm:text-lg">{project.tagline}</p>
        ) : null}

        <dl className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-ink-600">
          {forms.length > 0 ? (
            <div className="flex gap-1">
              <dt className="text-ink-400">{t.groups.form}</dt>
              <dd>{forms.join(" / ")}</dd>
            </div>
          ) : null}
          {platforms.length > 0 ? (
            <div className="flex gap-1">
              <dt className="text-ink-400">{t.groups.platform}</dt>
              <dd>{platforms.join(" · ")}</dd>
            </div>
          ) : null}
          <div className="flex gap-1">
            <dt className="text-ink-400">{t.maturity}</dt>
            <dd>{l.maturity[project.maturity] ?? project.maturity}</dd>
          </div>
          <div className="flex items-center gap-1">
            <dt className="text-ink-400">{t.maintenance}</dt>
            <dd className="flex items-center gap-1">
              <span
                className={`h-1.5 w-1.5 ${
                  project.maintenance_status === "active"
                    ? "bg-accent-500"
                    : project.maintenance_status === "low_activity"
                      ? "bg-ink-400"
                      : "bg-ink-300"
                }`}
              />
              {l.maintenance[project.maintenance_status] ?? project.maintenance_status}
            </dd>
          </div>
        </dl>

        {notices.length > 0 ? (
          <div className="mt-3 border border-ink-200 bg-white">
            {notices.map((n) => (
              <div
                key={n.label}
                className="flex gap-3 border-b border-ink-100 px-3 py-1.5 text-[11.5px] leading-5 last:border-b-0"
              >
                <span className="w-[86px] shrink-0 text-[10px] uppercase tracking-[0.1em] text-ink-400">
                  {n.label}
                </span>
                <span className="text-ink-600">{n.text}</span>
              </div>
            ))}
          </div>
        ) : null}
      </header>

      <div className="detail-grid mt-4 sm:mt-6">
          <section className="detail-media">
            <div className="mb-4 rounded-lg border border-ink-200 bg-ink-50 px-3 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <h2 className="text-sm font-semibold">{ui.experienceEvidence}</h2>
                {demoAvailable && externalDemo?.external_url ? (
                  <a href={externalDemo.external_url} target="_blank" rel="noopener noreferrer nofollow" className="ui-button !min-h-10 !text-xs">
                    {ui.tryDemo} <span aria-hidden="true">↗</span>
                  </a>
                ) : demoAvailable && packageDemo ? (
                  <a href="#project-access" className="ui-button !min-h-10 !text-xs">{ui.demoPackage}</a>
                ) : null}
              </div>
              <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs leading-5 text-ink-600">
                {demoNote ? <li>{demoNote}</li> : null}
                {items[0] ? <li>{l.purpose[items[0].purpose]}</li> : null}
                {hasOutcomeNotes ? (
                  <li><a href="#project-outcomes" className="underline decoration-ink-300 underline-offset-2 hover:text-ink-900">{ui.outcomesAndLimits}</a></li>
                ) : null}
                <li>
                  {latest ? (
                    <a href="#project-verification" className="underline decoration-ink-300 underline-offset-2 hover:text-ink-900">
                      {ui.evidenceVersion} v{latest.version} · {latest.display_level === "L0" ? t.unverifiedShort : l.level[latest.display_level]}
                    </a>
                  ) : ui.noEvidenceRelease}
                </li>
              </ul>
            </div>
            <SectionTitle>
              {d.gallery} · {items.length}
            </SectionTitle>
            <MediaGallery
              items={items.map((m) => ({
                id: m.id,
                purpose: m.purpose,
                caption: m.caption,
                width: m.width,
                height: m.height,
                release_id: m.release_id,
              }))}
              purposeLabels={l.purpose}
              noMedia={d.noMedia}
              versions={versions}
              zoomLabel={d.zoom}
              previewToken={previewToken}
              locale={locale}
            />
          </section>

          <aside id="project-access" tabIndex={-1} className="detail-access">
            <OffersCard offers={project.offers} projectSlug={project.slug} locale={locale} t={t} d={d} preview={!!previewToken} />
            {project.releases.some((release) => release.artifacts.length > 0) ? (
              <div className="mt-3 rounded-xl border border-ink-200 bg-ink-50">
                <ReleaseFiles key={project.id} releases={project.releases.map(({ id, version, artifacts, download_status }) => ({ id, version, artifacts, download_status }))} locale={locale} />
              </div>
            ) : null}
          </aside>

          <div className="detail-body flex flex-col gap-5">
          <section id="project-outcomes" className="scroll-mt-4 flex flex-col gap-5" lang={contentLocale}>
            <Block title={d.about} body={project.description_md} />
            <Block title={t.whatWorks} body={project.what_works_md} />
            {project.not_implemented_md ? (
              <Block title={t.notImplemented} body={project.not_implemented_md} />
            ) : null}
            {project.completion_note_md ? (
              <Block title={ui.aboutMaturity} body={project.completion_note_md} />
            ) : null}
            <Block title={t.knownIssues} body={project.known_issues_md} tone="warn" />
          </section>

          {project.releases.length > 0 ? (
            <section className="border-t border-ink-200 pt-4">
              <SectionTitle>
                {t.releases} · {project.releases.length}
              </SectionTitle>

              <div>
                {project.releases.map((r, i) => (
                  <ReleaseRow key={r.id} r={r} open={i === 0} t={t} l={l} locale={locale} />
                ))}
              </div>
            </section>
          ) : null}
        </div>

        <aside className="detail-facts flex flex-col gap-4">
          {/* 有版本时手机端隐藏：版本展开区里已经有一份规格，重复展示只是噪音 */}
          <section
            className={`border-t border-ink-200 pt-4 ${
              project.releases.length > 0 ? "hidden lg:block" : ""
            }`}
          >
            <SectionTitle boxed>{d.specsLatest}</SectionTitle>
            <div className="flex flex-col gap-1 py-2 text-[13px] leading-5 text-ink-600">
              {latest ? (
                <>
                  <Row k={d.versionKey} v={`v${latest.version}`} mono />
                  <Row k={d.released} v={fmtDate(latest.released_at)} mono />
                  {Object.entries(latest.toolchain ?? {}).map(([k, v]) => (
                    <Row key={k} k={k} v={String(v)} mono />
                  ))}
                  {latest.min_os_version ? <Row k="min OS" v={latest.min_os_version} mono /> : null}
                  <Row k={t.buildDeclared} v={l.build[latest.build_status] ?? latest.build_status} />
                  <Row k={t.runtimeDeclared} v={l.runtime[latest.runtime_status] ?? latest.runtime_status} />
                </>
              ) : (
                <span className="text-ink-400">{d.noVersion}</span>
              )}
              {toolTags.length > 0 ? (
                <div className="mt-1 flex flex-wrap gap-1 border-t border-ink-100 pt-2">
                  {toolTags.map((tag) => (
                    <span key={tag.id} className="tag">
                      {tag.name}
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          </section>

          <section id="project-verification" className="scroll-mt-4 border-t border-ink-200 pt-4">
            <SectionTitle boxed>{t.truth}</SectionTitle>
            <div className="flex flex-col gap-1.5 py-2 text-xs leading-5 text-ink-600">
              {latest ? <VerificationFacts r={latest} t={t} d={d} l={l} locale={locale} /> : null}
              <p className="border-t border-ink-100 pt-1.5">{d.truth1}</p>
              <p>{d.truth2}</p>
              {project.source_origin_note ? <p>{ui.ownershipNote} · <span lang={contentLocale}>{project.source_origin_note}</span></p> : null}
              {project.license_note ? <p>{ui.dependencyNote} · <span lang={contentLocale}>{project.license_note}</span></p> : null}
            </div>
          </section>

          {project.original_author ||
          project.upstream_repo_url ||
          project.upstream_spdx ||
          project.curation_note ? (
            <section className="border-t border-ink-200 pt-4">
              <SectionTitle boxed>{d.originTitle}</SectionTitle>
              <div className="flex flex-col gap-1.5 py-2 text-xs leading-5 text-ink-600">
                {project.original_author ? (
                  <Row k={d.originalAuthor} v={project.original_author} />
                ) : null}
                {project.upstream_repo_url ? (
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="shrink-0 text-ink-400">{d.upstreamProject}</span>
                    <a
                      href={project.upstream_repo_url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="mono truncate text-right text-ink-700 underline hover:text-ink-900"
                    >
                      {project.upstream_repo_url}
                    </a>
                  </div>
                ) : null}
                {project.upstream_spdx ? (
                  <Row k={d.originalLicense} v={project.upstream_spdx} mono />
                ) : project.upstream_repo_url ? (
                  <Row k={d.originalLicense} v={d.licenseUnknown} />
                ) : null}
                {project.curation_note ? (
                  <p className="border-t border-ink-100 pt-1.5">
                    <span className="text-ink-400">{d.curatedBy}：</span>
                    <span className="whitespace-pre-wrap">{project.curation_note}</span>
                  </p>
                ) : null}
              </div>
            </section>
          ) : null}
        </aside>
      </div>
      {showMobileAccess ? <MobileAccess targetId="project-access" label={ui.quickAccess} /> : null}
    </article>
  );
}

function SectionTitle({ children, boxed }: { children: React.ReactNode; boxed?: boolean }) {
  return <h2 className={`${boxed ? "mb-1 text-[17px]" : "mb-3 text-xl"} font-semibold tracking-tight text-ink-900`}>{children}</h2>;
}

function Row({ k, v, mono }: { k: string; v: string; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="shrink-0 text-ink-400">{k}</span>
      <span className={`min-w-0 break-words text-right ${mono ? "mono" : ""}`}>{v}</span>
    </div>
  );
}

function VerificationFacts({
  r,
  t,
  d,
  l,
  locale,
}: {
  r: Release;
  t: ReturnType<typeof getDict>;
  d: ReturnType<typeof getDict>["detail"];
  l: ReturnType<typeof lex>;
  locale: string;
}) {
  const v = r.verification;
  const ui = uiCopy(locale);
  const resultText = { pass: ui.verifiedPass, fail: ui.verifiedFail, unknown: ui.verifiedInconclusive, skipped: ui.verifiedSkipped };
  const envText = (env?: Record<string, string>) => Object.entries(env ?? {}).map(([key, value]) => `${key} ${value}`).join(" · ");
  const results = [
    { label: ui.latestBuildEvidence, record: v?.latest_build, env: envText(v?.latest_build?.environment) },
    { label: ui.latestRunEvidence, record: v?.latest_run, env: "" },
  ];

  return (
    <div className="flex flex-col gap-1">
      <span>
        <span className="text-ink-500">{d.declared}</span> · {l.build[r.build_status] ?? r.build_status} /{" "}
        {l.runtime[r.runtime_status] ?? r.runtime_status}
      </span>
      <span>
        <span className="text-ink-500">{ui.displayLevel}</span> · {r.display_level === "L0" ? t.unverifiedShort : l.level[r.display_level]}
        {v?.is_stale ? ` · ${t.stale}` : ""}
      </span>
      {results.map(({ label, record, env }) => (
        <span key={label}>
          <span className="text-ink-500">{label}</span> · {record?.result ? resultText[record.result] : ui.verifiedUnknown}
          {env ? ` · ${env}` : ""}{record?.at ? ` · ${fmtDate(record.at)}` : ""}
        </span>
      ))}
      {v && v.historical_build_pass_envs.length > 0 ? (
        <span>
          <span className="text-ink-500">{d.historicalPass}</span> · {v.historical_build_pass_envs.map(envText).join(" / ")} · {d.firstPass} {fmtDate(v.first_build_pass_at)}
        </span>
      ) : null}
    </div>
  );
}

function ReleaseRow({
  r,
  open,
  t,
  l,
  locale,
}: {
  r: Release;
  open: boolean;
  t: ReturnType<typeof getDict>;
  l: ReturnType<typeof lex>;
  locale: string;
}) {
  const d = t.detail;
  const level = r.display_level;

  return (
    <details open={open} className="group border-b border-ink-200 last:border-b-0">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 rounded-md px-2 py-3 hover:bg-ink-50">
        <span className="mono text-[12.5px] text-ink-900">v{r.version}</span>
        {r.channel === "beta" ? <span className="tag">beta</span> : null}
        <span className="text-[11px] text-ink-400">{fmtDate(r.released_at)}</span>
        <span className="text-[11px] text-ink-400">
          {r.artifacts.length} {d.files}
        </span>
        <span className="ml-auto flex items-center gap-2 text-[10.5px] text-ink-400">
          <span className={level === "L0" ? "" : "text-ink-900"}>{l.level[level] ?? level}</span>
          <span className="text-ink-300 group-open:hidden">＋</span>
          <span className="hidden text-ink-300 group-open:inline">－</span>
        </span>
      </summary>

      <div className="flex flex-col gap-3 border-t border-ink-100 px-2 py-3">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-0.5 text-[11px] leading-5 text-ink-600">
            <span className="text-[10px] uppercase tracking-[0.12em] text-ink-400">{t.specs}</span>
            {Object.entries(r.toolchain ?? {}).map(([k, v]) => (
              <Row key={k} k={k} v={String(v)} mono />
            ))}
            {r.min_os_version ? <Row k="min OS" v={r.min_os_version} mono /> : null}
          </div>

          <div className="flex flex-col gap-0.5 text-[11px] leading-5 text-ink-600">
            <span className="text-[10px] uppercase tracking-[0.12em] text-ink-400">{t.truth}</span>
            <VerificationFacts r={r} t={t} d={d} l={l} locale={locale} />
          </div>
        </div>

        {r.artifacts.length > 0 ? (
          <details className="border-t border-ink-200 pt-2 text-[11px] leading-5 text-ink-600">
            <summary className="flex cursor-pointer list-none items-center gap-2">
              <span className="text-[10px] uppercase tracking-[0.12em] text-ink-400">{d.files}</span>
              <span className="min-w-0 break-all text-ink-800">
                {r.artifacts.map((a) => a.filename).join("、")}
              </span>
              <span className="text-ink-400">
                {r.artifacts.every((a) => a.bytes != null) ? formatFileSize(r.artifacts.reduce((n, a) => n + (a.bytes ?? 0), 0), locale) : uiCopy(locale).sizeUnknown}
              </span>
              <span className="ml-auto text-[10px] text-ink-400 underline">{d.fileDetail}</span>
            </summary>
            <div className="mt-1 flex flex-col gap-1">
              {r.artifacts.map((a) => (
                <div key={a.id} className="grid grid-cols-1 gap-x-3 text-[10.5px] text-ink-500 sm:grid-cols-[1fr_auto]">
                  <span className="mono break-all text-ink-700">{a.filename}</span>
                  <span className="text-ink-400">{a.bytes != null ? formatFileSize(a.bytes, locale) : "—"}</span>
                  {a.sha256 ? (
                    <span className="mono break-all text-ink-300 sm:col-span-2">sha256 {a.sha256}</span>
                  ) : null}
                  {a.providers && a.providers.length > 0 ? (
                    <span className="flex flex-wrap gap-1 sm:col-span-2">
                      {a.providers.map((p) => (
                        <span key={p} className="tag">
                          {providerLabel(locale, p)}
                        </span>
                      ))}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>
          </details>
        ) : null}

        {r.notes_md ? (
          <div className="border-t border-ink-200 pt-2 text-[11.5px] leading-5 text-ink-600">
            <span className="text-[10px] uppercase tracking-[0.12em] text-ink-400">{d.versionNotes}</span>
            <p className="mt-0.5 whitespace-pre-wrap">{r.notes_md}</p>
          </div>
        ) : null}
        {r.known_issues_md ? (
          <div className="text-[11.5px] leading-5 text-accent-600">
            <span className="text-[10px] uppercase tracking-[0.12em]">{t.knownIssues}</span>
            <p className="mt-0.5 whitespace-pre-wrap text-ink-600">{r.known_issues_md}</p>
          </div>
        ) : null}

        {r.upstream_version || r.upstream_commit_sha || r.upstream_spdx || r.modification_note ? (
          <div className="border-t border-ink-200 pt-2 text-[11px] leading-5 text-ink-600">
            <span className="text-[10px] uppercase tracking-[0.12em] text-ink-400">{d.originTitle}</span>
            <div className="mt-0.5 flex flex-col gap-0.5">
              {r.upstream_version ? <Row k={d.upstreamVersion} v={r.upstream_version} mono /> : null}
              {r.upstream_commit_sha ? <Row k="commit" v={r.upstream_commit_sha} mono /> : null}
              {r.upstream_spdx ? <Row k={d.originalLicense} v={r.upstream_spdx} mono /> : null}
              {r.redistribution_status ? (
                <Row k={d.redistributionLabel} v={d.redistribution[r.redistribution_status] ?? r.redistribution_status} />
              ) : null}
            </div>
            {r.modification_note ? (
              <p className="mt-1 whitespace-pre-wrap">
                <span className="text-ink-400">{d.curatedBy}：</span>
                {r.modification_note}
              </p>
            ) : null}
          </div>
        ) : null}
        {r.third_party_note ? (
          <div className="border-t border-ink-200 pt-2 text-[11px] leading-5 text-ink-600">
            <span className="text-[10px] uppercase tracking-[0.12em] text-ink-400">{d.thirdPartyNote}</span>
            <p className="mt-0.5 whitespace-pre-wrap">{r.third_party_note}</p>
          </div>
        ) : null}
      </div>
    </details>
  );
}

function Block({ title, body, tone }: { title: string; body?: string | null; tone?: "warn" }) {
  return (
    <section className="border-t border-ink-200 pt-4">
      <SectionTitle>{title}</SectionTitle>
      <div
        className={`whitespace-pre-wrap break-words text-sm leading-7 ${
          tone === "warn" ? "rounded-lg bg-ink-50 p-3 text-ink-800" : "text-ink-700"
        }`}
      >
        {body && body.trim() ? body : "—"}
      </div>
    </section>
  );
}

function OffersCard({
  offers,
  projectSlug,
  locale,
  t,
  d,
  preview,
}: {
  offers: Offer[];
  projectSlug: string;
  locale: string;
  t: ReturnType<typeof getDict>;
  d: ReturnType<typeof getDict>["detail"];
  preview?: boolean;
}) {
  const ui = uiCopy(locale);
  return (
    <section className="rounded-xl border border-ink-200 bg-ink-50 p-4">
      <SectionTitle>{offers.length ? t.offers : t.showOnly}</SectionTitle>
      {offers.length === 0 ? (
        <p className="text-sm leading-6 text-ink-600">{ui.showOnlyHint}</p>
      ) : (
        <ul>
          {offers.map((o) => (
            <li key={o.id} className="border-b border-ink-200 py-2.5 last:border-b-0 last:pb-0">
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[12.5px] text-ink-900">{d.delivery[o.delivery_type] ?? o.delivery_type}</span>
                <span className="mono text-[12px] text-ink-900">{priceText(o, d)}</span>
              </div>
              <p className="mt-0.5 text-[10.5px] leading-4 text-ink-400">
                {d.scope[o.grant_scope] ?? o.grant_scope} · {d.fileUnit(o.artifact_count)}
                {o.license ? ` · ${o.license.name} ${o.license.version}` : ""}
              </p>
              {o.license?.summary_md ? (
                <details className="mt-2 border-t border-ink-200 pt-2 text-xs text-ink-600">
                  <summary className="cursor-pointer font-semibold">{ui.license}</summary>
                  <p className="mt-1 whitespace-pre-wrap break-words">{o.license.summary_md}</p>
                </details>
              ) : null}
              {preview ? (
                <button
                  type="button"
                  disabled
                  className="ui-button mt-2 w-full"
                >
                  {ui.previewClaim}
                </button>
              ) : o.access_policy === "login" ? (
                <ClaimButton offerId={o.id} projectSlug={projectSlug} locale={locale} label={t.getFree} />
              ) : o.access_policy === "public" && o.external_url ? (
                <a
                  href={o.external_url}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="ui-button ui-primary mt-2 w-full"
                >
                  {d.openLink}
                </a>
              ) : (
                <button
                  type="button"
                  disabled
                  title={t.notWired}
                  className="ui-button mt-2 w-full"
                >
                  {o.access_policy === "purchase" ? t.purchase : "—"}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
