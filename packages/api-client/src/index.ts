// 由 contracts/openapi.yaml 生成，请勿手改 schema.d.ts。
// 需要改类型时：改契约 → `make api-types`。
export type { paths, components, operations } from "./schema";

import type { components, operations } from "./schema";

type S = components["schemas"];

export type User = S["User"];
export type AdminUser = S["AdminUser"];
export type Category = S["Category"];
export type Tag = S["Tag"];
export type ProjectSummary = S["ProjectSummary"];
export type ProjectDetail = S["ProjectDetail"];
export type Media = S["Media"];
export type Offer = S["Offer"];
export type OfferPrice = S["OfferPrice"];
export type LicenseVersion = S["LicenseVersion"];
export type ReleaseBrief = S["ReleaseBrief"];
export type Release = S["Release"];
export type VerificationView = S["VerificationView"];
export type ArtifactBrief = S["ArtifactBrief"];
export type ArtifactLocation = S["ArtifactLocation"];
export type Entitlement = S["Entitlement"];
export type LibraryItem = S["LibraryItem"];
export type Violation = S["Violation"];
export type PublishCheckResult = S["PublishCheckResult"];

export type AdminProjectSummary = S["AdminProjectSummary"];
export type AdminProject = S["AdminProject"];
export type AdminProjectPatch = S["AdminProjectPatch"];
export type AdminRelease = S["AdminRelease"];
export type AdminArtifact = S["AdminArtifact"];
export type AdminMedia = S["AdminMedia"];
export type AdminOffer = S["AdminOffer"];
export type AdminLicense = S["AdminLicense"];
export type TaxItem = S["TaxItem"];
export type ReleaseInput = S["ReleaseInput"];

export type ApiMeta = S["Meta"];
export type ApiError = S["ErrorEnvelope"];

type Ops = operations;
/** 从 OpenAPI operation 的 requestBody 推导请求类型，避免再手写一份输入 DTO。 */
export type AdminCreateProjectInput =
  NonNullable<Ops["adminCreateProject"]["requestBody"]>["content"]["application/json"];
export type AdminUpdateProjectInput =
  NonNullable<Ops["adminUpdateProject"]["requestBody"]>["content"]["application/json"];
export type AdminPresignInput =
  NonNullable<Ops["adminPresignUpload"]["requestBody"]>["content"]["application/json"];
export type AdminCompleteUploadInput =
  NonNullable<Ops["adminCompleteUpload"]["requestBody"]>["content"]["application/json"];
export type AdminCreateOfferInput =
  NonNullable<Ops["adminCreateOffer"]["requestBody"]>["content"]["application/json"];
export type AdminSetOfferArtifactsInput =
  NonNullable<Ops["adminSetOfferArtifacts"]["requestBody"]>["content"]["application/json"];
export type AdminUpdateMediaInput =
  NonNullable<Ops["adminUpdateMedia"]["requestBody"]>["content"]["application/json"];
export type AdminUpdateOfferInput =
  NonNullable<Ops["adminUpdateOffer"]["requestBody"]>["content"]["application/json"];
export type AdminCreateExternalArtifactInput =
  NonNullable<Ops["adminCreateExternalArtifact"]["requestBody"]>["content"]["application/json"];
export type AdminArtifactLocationInput =
  NonNullable<Ops["adminAddArtifactLocation"]["requestBody"]>["content"]["application/json"];
export type AdminSetSalesStatusInput =
  NonNullable<Ops["adminSetSalesStatus"]["requestBody"]>["content"]["application/json"];
export type AdminAddVerificationInput =
  NonNullable<Ops["adminAddVerification"]["requestBody"]>["content"]["application/json"];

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
