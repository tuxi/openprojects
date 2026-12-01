// 由 contracts/openapi.yaml 生成，请勿手改 schema.d.ts。
// 需要改类型时：改契约 → `make api-types`。
export type { paths, components, operations } from "./schema";

import type { components } from "./schema";

export type User = components["schemas"]["User"];
export type ProjectSummary = components["schemas"]["ProjectSummary"];
export type ProjectDetail = components["schemas"]["ProjectDetail"];
export type Offer = components["schemas"]["Offer"];
export type Release = components["schemas"]["Release"];
export type Entitlement = components["schemas"]["Entitlement"];
export type LibraryItem = components["schemas"]["LibraryItem"];
export type Violation = components["schemas"]["Violation"];
export type PublishCheckResult = components["schemas"]["PublishCheckResult"];

export type ApiMeta = components["schemas"]["Meta"];
export type ApiError = components["schemas"]["ErrorEnvelope"];

/** 极薄的 fetch 封装：只负责带 cookie、解析 envelope、抛出结构化错误。 */
export async function apiFetch<T>(base: string, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${base}${path}`, {
    credentials: "include",
    headers: { "content-type": "application/json", accept: "application/json" },
    ...init,
  });
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (body as ApiError | null)?.error;
    const e = new Error(err?.message ?? `HTTP ${res.status}`);
    (e as Error & { code?: string; violations?: unknown }).code = err?.code;
    (e as Error & { code?: string; violations?: unknown }).violations = err?.violations;
    throw e;
  }
  return (body as { data: T }).data;
}
