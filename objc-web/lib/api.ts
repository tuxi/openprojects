export type Locale = "zh-Hans" | "en";

export type Category = { id: string; slug: string; name: string; parent_id: string | null };
export type Tag = { id: string; slug: string; kind: string; name: string };

export type ReleaseBrief = {
  id: string;
  version: string;
  released_at: string | null;
  display_level: "L0" | "L1" | "L2" | "L3";
};

export type ProjectSummary = {
  id: string;
  slug: string;
  title: string;
  tagline: string;
  cover_url: string | null;
  cover_purpose: string | null;
  category: Category | null;
  forms: string[];
  tags: Tag[];
  maturity: string;
  maintenance_status: string;
  has_free_source: boolean;
  has_paid_source: boolean;
  has_demo: boolean;
  has_repo_link: boolean;
  latest_release: ReleaseBrief | null;
  published_at: string | null;
};

export type Offer = {
  id: string;
  code: string;
  delivery_type: "source" | "binary" | "demo" | "repository" | "license";
  access_policy: "public" | "login" | "purchase";
  grant_scope: "single_release" | "all_releases" | "include_future";
  external_url: string | null;
  prices: { currency: string; amount_minor: number }[];
  license: { name: string; version: string } | null;
  artifact_count: number;
};

export type Artifact = { id: string; kind: string; filename: string; bytes: number; sha256: string };

export type Release = ReleaseBrief & {
  build_number: string | null;
  channel: string;
  status: string;
  download_status: string;
  build_status: string;
  runtime_status: string;
  toolchain: Record<string, string>;
  min_os_version: string | null;
  notes_md: string;
  known_issues_md: string | null;
  tags: Tag[];
  artifacts: Artifact[];
  verification: {
    display_level: string;
    latest_build: { result: string; at: string; environment: Record<string, unknown> } | null;
    latest_run: { result: string; at: string } | null;
    historical_build_pass_envs: Record<string, unknown>[];
    first_build_pass_at: string | null;
    is_stale: boolean;
  } | null;
};

export type Media = {
  id: string;
  kind: string;
  purpose: "live" | "historical" | "concept" | "technical" | "artwork";
  url: string;
  width: number | null;
  height: number | null;
  caption: string | null;
  release_id: string | null;
  is_primary: boolean;
};

export type ProjectDetail = ProjectSummary & {
  description_md: string;
  requirements_md: string | null;
  what_works_md: string;
  not_implemented_md: string | null;
  known_issues_md: string;
  completion_note_md: string | null;
  development_method: string;
  source_origin: string;
  source_origin_note: string | null;
  license_note: string | null;
  download_blocked: boolean;
  download_blocked_reason: string | null;
  media: Media[];
  offers: Offer[];
  releases: Release[];
};

export async function getPreview(locale: string, token: string): Promise<ProjectResult | null> {
  const res = await request<ProjectDetail>(
    `/api/v1/preview/${encodeURIComponent(token)}?locale=${encodeURIComponent(locale)}`,
    0,
  );
  if (!res) return null;
  return { project: res.data, isFallback: res.meta?.is_fallback ?? false, locale: res.meta?.locale ?? locale };
}

export const PREVIEW_QUERY = "pv";

const BASE = process.env.OBJC_API_BASE ?? "http://127.0.0.1:8080";

type Envelope<T> = { data: T; meta: { locale: string; is_fallback: boolean; total?: number } };

async function request<T>(path: string, revalidate = 30): Promise<Envelope<T> | null> {
  try {
    // 列表带筛选参数，必须每次实时取，否则切换筛选会读到上一次的缓存
    const init: RequestInit =
      revalidate === 0
        ? { cache: "no-store" }
        : { next: { revalidate } as RequestInit["next"] };
    const res = await fetch(`${BASE}${path}`, {
      ...init,
      headers: { accept: "application/json" },
    });
    if (!res.ok) return null;
    return (await res.json()) as Envelope<T>;
  } catch {
    return null;
  }
}

export type ProjectFilters = {
  locale: string;
  q?: string;
  category?: string;
  platform?: string[];
  language?: string[];
  framework?: string[];
  form?: string[];
  availability?: string[];
  maintenance?: string[];
  maturity?: string[];
  build?: string[];
  updated?: string;
  sort?: string;
};

export async function listProjects(params: ProjectFilters): Promise<{ items: ProjectSummary[]; total: number }> {
  const qs = new URLSearchParams({ locale: params.locale });
  if (params.q) qs.set("q", params.q);
  if (params.category) qs.set("category", params.category);
  if (params.updated) qs.set("updated", params.updated);
  if (params.sort) qs.set("sort", params.sort);
  for (const key of ["platform", "language", "framework", "form", "availability", "maintenance", "maturity", "build"] as const) {
    for (const v of params[key] ?? []) qs.append(key, v);
  }
  const res = await request<ProjectSummary[]>(`/api/v1/projects?${qs.toString()}`, 0);
  return { items: res?.data ?? [], total: res?.meta.total ?? 0 };
}

export async function listTags(locale: string): Promise<Tag[]> {
  const res = await request<Tag[]>(`/api/v1/tags?locale=${locale}`, 300);
  return res?.data ?? [];
}

export type ProjectResult = {
  project: ProjectDetail;
  /** 服务端未命中目标语言，返回的是默认语言原文——前端必须提示，不能静默冒充 */
  isFallback: boolean;
  locale: string;
};

export async function getProject(locale: string, slug: string): Promise<ProjectResult | null> {
  const res = await request<ProjectDetail>(
    `/api/v1/projects/${encodeURIComponent(slug)}?locale=${locale}`,
    10,
  );
  if (!res) return null;
  return { project: res.data, isFallback: res.meta?.is_fallback ?? false, locale: res.meta?.locale ?? locale };
}

export async function listCategories(locale: string): Promise<Category[]> {
  const res = await request<Category[]>(`/api/v1/categories?locale=${locale}`, 300);
  return res?.data ?? [];
}
