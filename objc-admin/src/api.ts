type Meta = { locale: string; is_fallback: boolean; total?: number };
type Envelope<T> = { data: T; meta: Meta };
type ErrEnvelope = { error: { code: string; message: string; violations?: Violation[] } };

export type Violation = {
  code: string;
  severity: "block" | "warn" | "info";
  field?: string;
  message: string;
  hint?: string;
};

export type CheckResult = { block_count: number; warn_count: number; violations: Violation[] };

export type AdminProject = {
  id: string;
  slug: string;
  title: string;
  status: string;
  sales_status: string;
  updated_at: string;
  default_locale?: string;
  maturity?: string;
  maintenance_status?: string;
  development_method?: string;
  source_origin?: string;
  source_origin_note?: string | null;
  license_note?: string | null;
  forms?: string[];
  tag_slugs?: string[];
  primary_category_id?: string | null;
  is_featured?: boolean;
  download_blocked?: boolean;
  translations?: Translation[];
};

export type Translation = {
  locale: string;
  title: string;
  tagline?: string | null;
  description_md?: string | null;
  requirements_md?: string | null;
  what_works_md?: string | null;
  not_implemented_md?: string | null;
  known_issues_md?: string | null;
  completion_note_md?: string | null;
};

export type Release = {
  id: string;
  version: string;
  channel: string;
  status: string;
  download_status: string;
  build_status: string;
  runtime_status: string;
  toolchain: Record<string, string>;
  min_os_version?: string | null;
  sealed: boolean;
  artifact_count: number;
  bytes_total: number;
  notes_md: string;
  known_issues_md?: string | null;
  install_md?: string | null;
  tag_slugs: string[];
  artifacts: Artifact[];
  released_at?: string | null;
};

export type Artifact = {
  id: string;
  release_id: string;
  release_version?: string;
  kind: string;
  filename: string;
  bytes: number;
  sha256: string;
  storage_version_id?: string | null;
};

export type Media = {
  id: string;
  kind: string;
  purpose: string;
  bytes: number;
  width?: number | null;
  height?: number | null;
  caption?: string | null;
  url?: string;
};

export type Offer = {
  id: string;
  code: string;
  delivery_type: string;
  access_policy: string;
  grant_scope: string;
  license_id?: string | null;
  license_name?: string | null;
  external_url?: string | null;
  prices: { currency: string; amount_minor: number }[];
  artifact_ids: string[];
};

export type License = {
  id: string;
  license_id: string;
  code: string;
  version: string;
  name: string;
  kind: string;
  resale_allowed: boolean;
};

export type TaxItem = { id: string; slug: string; name: string; kind?: string };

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
    const err = (body as ErrEnvelope | null)?.error;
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
    call<{ id: string; email: string; display_name: string; role: string }>("/admin/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),

  me: () => call<{ id: string; email: string; display_name: string; role: string }>("/admin/api/me"),

  listProjects: () => call<AdminProject[]>("/admin/api/projects"),

  createProject: (input: { slug: string; title: string; default_locale: string; forms: string[] }) =>
    call<AdminProject>("/admin/api/projects", { method: "POST", body: JSON.stringify(input) }),

  getProject: (id: string) => call<AdminProject>(`/admin/api/projects/${id}`),

  patchProject: (id: string, body: unknown) =>
    call<AdminProject>(`/admin/api/projects/${id}`, { method: "PATCH", body: JSON.stringify(body) }),

  taxonomy: () => call<{ categories: TaxItem[]; tags: TaxItem[] }>("/admin/api/taxonomy"),
  licenses: () => call<License[]>("/admin/api/licenses"),

  releases: (id: string) => call<Release[]>(`/admin/api/projects/${id}/releases`),
  createRelease: (id: string, body: unknown) =>
    call<{ id: string }>(`/admin/api/projects/${id}/releases`, { method: "POST", body: JSON.stringify(body) }),
  publishRelease: (releaseId: string) =>
    call<{ status: string }>(`/admin/api/releases/${releaseId}/publish`, { method: "POST" }),

  media: (id: string) => call<Media[]>(`/admin/api/projects/${id}/media`),
  offers: (id: string) => call<Offer[]>(`/admin/api/projects/${id}/offers`),
  artifacts: (id: string) => call<Artifact[]>(`/admin/api/projects/${id}/artifacts`),
  createOffer: (id: string, body: unknown) =>
    call<{ id: string }>(`/admin/api/projects/${id}/offers`, { method: "POST", body: JSON.stringify(body) }),
  setManifest: (offerId: string, artifactIds: string[]) =>
    call<string[]>(`/admin/api/offers/${offerId}/artifacts`, {
      method: "PUT",
      body: JSON.stringify({ artifact_ids: artifactIds }),
    }),

  presign: (body: {
    purpose: string;
    project_id: string;
    filename: string;
    size: number;
    sha256: string;
    content_type?: string;
  }) =>
    call<{ upload_id: string; upload_url: string }>("/admin/api/uploads/presign", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  completeUpload: (body: unknown) =>
    call<{ type: string; id: string; storage_version_id?: string }>("/admin/api/uploads/complete", {
      method: "POST",
      body: JSON.stringify(body),
    }),

  previewToken: (id: string) =>
    call<{ token: string; path: string; expires_at: string }>(`/admin/api/projects/${id}/preview-token`, {
      method: "POST",
    }),

  updateMedia: (id: string, body: unknown) =>
    call<{ ok: boolean }>(`/admin/api/media/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
  deleteMedia: (id: string) => call<{ ok: boolean }>(`/admin/api/media/${id}`, { method: "DELETE" }),
  reorderMedia: (projectId: string, ids: string[]) =>
    call<{ ok: boolean }>(`/admin/api/projects/${projectId}/media/order`, {
      method: "PUT",
      body: JSON.stringify({ ids }),
    }),

  updateOffer: (id: string, body: unknown) =>
    call<{ ok: boolean }>(`/admin/api/offers/${id}`, { method: "PATCH", body: JSON.stringify(body) }),

  publishCheck: (id: string) => call<CheckResult>(`/admin/api/projects/${id}/publish-check`, { method: "POST" }),
  publish: (id: string) => call<AdminProject>(`/admin/api/projects/${id}/publish`, { method: "POST" }),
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
