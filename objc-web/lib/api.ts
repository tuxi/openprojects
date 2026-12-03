import type {
  Category,
  Media,
  Offer,
  ProjectDetail,
  ProjectSummary,
  Release,
  Tag,
} from "@objc/api-client";
import { cookies } from "next/headers";

export type { Category, Media, Offer, ProjectDetail, ProjectSummary, Release, Tag };

export type Locale = "zh-Hans" | "en";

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

export type SessionState = "anonymous" | "authenticated" | "unavailable";

export async function getSessionState(): Promise<SessionState> {
  const session = (await cookies()).get("objc_session");
  if (!session?.value) return "anonymous";

  try {
    const response = await fetch(`${BASE}/api/v1/me`, {
      headers: { Cookie: `objc_session=${encodeURIComponent(session.value)}` },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(3000),
    });
    const status = response.status;
    await response.body?.cancel();
    if (status === 200) return "authenticated";
    if (status === 401) return "anonymous";
  } catch {
    return "unavailable";
  }
  return "unavailable";
}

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

export async function listProjects(params: ProjectFilters): Promise<{ items: ProjectSummary[]; total: number; unavailable: boolean; isFallback: boolean }> {
  const qs = new URLSearchParams({ locale: params.locale });
  if (params.q) qs.set("q", params.q);
  if (params.category) qs.set("category", params.category);
  if (params.updated) qs.set("updated", params.updated);
  if (params.sort) qs.set("sort", params.sort);
  for (const key of ["platform", "language", "framework", "form", "availability", "maintenance", "maturity", "build"] as const) {
    for (const v of params[key] ?? []) qs.append(key, v);
  }
  const res = await request<ProjectSummary[]>(`/api/v1/projects?${qs.toString()}`, 0);
  return { items: res?.data ?? [], total: res?.meta?.total ?? 0, unavailable: !res, isFallback: res?.meta?.is_fallback ?? false };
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
