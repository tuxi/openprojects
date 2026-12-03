import type {
  AdminAddVerificationInput,
  AdminArtifact as Artifact,
  AdminArtifactLocationInput,
  AdminCompleteUploadInput,
  AdminCreateExternalArtifactInput,
  AdminCreateOfferInput,
  AdminCreateProjectInput,
  AdminLicense as License,
  AdminMedia as Media,
  AdminOffer as Offer,
  AdminPresignInput,
  AdminProject,
  AdminProjectPatch,
  AdminProjectSummary,
  AdminRelease as Release,
  AdminSetSalesStatusInput,
  AdminUpdateMediaInput,
  AdminUpdateOfferInput,
  AdminUser,
  ApiError as ApiErrorEnvelope,
  ApiMeta,
  ArtifactLocation,
  PublishCheckResult as CheckResult,
  ReleaseInput,
  TaxItem,
  Violation,
} from "@objc/api-client";

export type {
  Artifact,
  ArtifactLocation,
  License,
  Media,
  Offer,
  AdminProject,
  AdminProjectPatch,
  AdminProjectSummary,
  Release,
  AdminUser,
  CheckResult,
  ReleaseInput,
  TaxItem,
  Violation,
};

/** 由契约中的 AdminProject.translations 推导，不另写一份翻译 DTO。 */
export type Translation = AdminProject["translations"][number];

type Envelope<T> = { data: T; meta: ApiMeta };

export class ApiError extends Error {
  code: string;
  violations?: Violation[];
  constructor(code: string, message: string, violations?: Violation[]) {
    super(message);
    this.code = code;
    this.violations = violations;
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    credentials: "include",
    headers: { "content-type": "application/json", accept: "application/json" },
    ...init,
  });
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (body as ApiErrorEnvelope | null)?.error;
    throw new ApiError(err?.code ?? "UNKNOWN", err?.message ?? `请求失败 (${res.status})`, err?.violations);
  }
  return (body as Envelope<T>).data;
}

/** 浏览器端计算 sha256，供两阶段上传声明使用（服务端仍会重算）。 */
export async function sha256Hex(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export const api = {
  login: (email: string, password: string) =>
    call<AdminUser>("/admin/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),

  logout: () => call<void>("/admin/api/auth/logout", { method: "POST" }),

  me: () => call<AdminUser>("/admin/api/me"),

  listProjects: () => call<AdminProjectSummary[]>("/admin/api/projects"),

  createProject: (input: AdminCreateProjectInput) =>
    call<AdminProjectSummary>("/admin/api/projects", { method: "POST", body: JSON.stringify(input) }),

  getProject: (id: string) => call<AdminProject>(`/admin/api/projects/${id}`),

  patchProject: (id: string, body: AdminProjectPatch) =>
    call<AdminProject>(`/admin/api/projects/${id}`, { method: "PATCH", body: JSON.stringify(body) }),

  taxonomy: () => call<{ categories: TaxItem[]; tags: TaxItem[] }>("/admin/api/taxonomy"),
  licenses: () => call<License[]>("/admin/api/licenses"),

  releases: (id: string) => call<Release[]>(`/admin/api/projects/${id}/releases`),
  createRelease: (id: string, body: ReleaseInput) =>
    call<{ id: string }>(`/admin/api/projects/${id}/releases`, { method: "POST", body: JSON.stringify(body) }),
  updateRelease: (releaseId: string, body: ReleaseInput) =>
    call<void>(`/admin/api/releases/${releaseId}`, { method: "PATCH", body: JSON.stringify(body) }),
  publishRelease: (releaseId: string) =>
    call<{ status: string }>(`/admin/api/releases/${releaseId}/publish`, { method: "POST" }),

  media: (id: string) => call<Media[]>(`/admin/api/projects/${id}/media`),
  offers: (id: string) => call<Offer[]>(`/admin/api/projects/${id}/offers`),
  artifacts: (id: string) => call<Artifact[]>(`/admin/api/projects/${id}/artifacts`),
  createOffer: (id: string, body: AdminCreateOfferInput) =>
    call<{ id: string }>(`/admin/api/projects/${id}/offers`, { method: "POST", body: JSON.stringify(body) }),
  setManifest: (offerId: string, artifactIds: string[]) =>
    call<string[]>(`/admin/api/offers/${offerId}/artifacts`, {
      method: "PUT",
      body: JSON.stringify({ artifact_ids: artifactIds }),
    }),

  presign: (body: AdminPresignInput) =>
    call<{ upload_id: string; upload_url: string }>("/admin/api/uploads/presign", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  completeUpload: (body: AdminCompleteUploadInput) =>
    call<{ type: string; id: string; storage_version_id?: string }>("/admin/api/uploads/complete", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  previewToken: (id: string) =>
    call<{ token: string; path: string; expires_at: string }>(`/admin/api/projects/${id}/preview-token`, {
      method: "POST",
    }),

  deleteArtifact: (id: string) =>
    call<{ ok: boolean }>(`/admin/api/artifacts/${id}`, { method: "DELETE" }),

  // 第三方分发渠道：登记外部产物 + 渠道增删改（不产生新 Release）
  createExternalArtifact: (releaseId: string, body: AdminCreateExternalArtifactInput) =>
    call<{ artifact_id: string; location_id: string }>(
      `/admin/api/releases/${releaseId}/artifacts/external`,
      { method: "POST", body: JSON.stringify(body) },
    ),
  addArtifactLocation: (artifactId: string, body: AdminArtifactLocationInput) =>
    call<{ location_id: string }>(`/admin/api/artifacts/${artifactId}/locations`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  updateArtifactLocation: (id: string, body: AdminArtifactLocationInput) =>
    call<{ ok: boolean }>(`/admin/api/artifact-locations/${id}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),
  deleteArtifactLocation: (id: string) =>
    call<{ ok: boolean }>(`/admin/api/artifact-locations/${id}`, { method: "DELETE" }),

  updateMedia: (id: string, body: AdminUpdateMediaInput) =>
    call<{ ok: boolean }>(`/admin/api/media/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteMedia: (id: string) => call<{ ok: boolean }>(`/admin/api/media/${id}`, { method: "DELETE" }),
  reorderMedia: (projectId: string, ids: string[]) =>
    call<{ ok: boolean }>(`/admin/api/projects/${projectId}/media/order`, {
      method: "PUT",
      body: JSON.stringify({ ids }),
    }),

  updateOffer: (id: string, body: AdminUpdateOfferInput) =>
    call<{ ok: boolean }>(`/admin/api/offers/${id}`, { method: "PATCH", body: JSON.stringify(body) }),

  addVerification: (releaseId: string, body: AdminAddVerificationInput) =>
    call<{ id: string }>(`/admin/api/releases/${releaseId}/verifications`, {
      method: "POST",
      body: JSON.stringify(body),
    }),

  publishCheck: (id: string) => call<CheckResult>(`/admin/api/projects/${id}/publish-check`, { method: "POST" }),
  publish: (id: string) => call<AdminProjectSummary>(`/admin/api/projects/${id}/publish`, { method: "POST" }),
  setSalesStatus: (id: string, body: AdminSetSalesStatusInput) =>
    call<{ sales_status: string }>(`/admin/api/projects/${id}/sales-status`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  delist: (id: string) =>
    call<{ status: string }>(`/admin/api/projects/${id}/delist`, { method: "POST" }),
  blockDownloads: (id: string, body: { blocked: boolean; reason: string }) =>
    call<{ blocked: boolean }>(`/admin/api/projects/${id}/block-downloads`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
};

/** 两阶段上传：预签名 → PUT 直传 → 服务端校验落库。 */
export async function uploadFile(
  projectId: string,
  file: File,
  purpose: "artifact" | "media",
  extra: Record<string, unknown>,
) {
  const sha = await sha256Hex(file);
  const pre = await api.presign({
    purpose,
    project_id: projectId,
    filename: file.name,
    size: file.size,
    sha256: sha,
    content_type: file.type || "application/octet-stream",
  });
  const put = await fetch(pre.upload_url, {
    method: "PUT",
    body: file,
    headers: { "content-type": file.type || "application/octet-stream" },
  });
  if (!put.ok) throw new ApiError("UPLOAD_FAILED", `直传失败 (${put.status})`);
  return api.completeUpload({ upload_id: pre.upload_id, ...extra });
}
