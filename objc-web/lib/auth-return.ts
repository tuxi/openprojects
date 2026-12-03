const localOrigin = "https://objc.invalid";
const discoverParams = new Set([
  "q", "category", "platform", "language", "framework", "form", "availability",
  "maintenance", "maturity", "build", "updated", "sort", "page",
]);

export function authDestination(value: string | null, locale: string): string {
  const root = locale === "en" ? "/en" : "/zh-Hans";
  const fallback = `${root}/library`;
  if (!value?.startsWith("/") || value.includes("\\") || Array.from(value).some(char => char.charCodeAt(0) <= 32 || char.charCodeAt(0) === 127)) {
    return fallback;
  }

  let url: URL;
  try {
    url = new URL(value, localOrigin);
  } catch {
    return fallback;
  }
  if (url.origin !== localOrigin || url.username || url.password) return fallback;

  // Rebuild the destination from recognized route segments and known UI state.
  const segments = url.pathname.replace(/\/$/, "").split("/");
  if (segments[1] !== "en" && segments[1] !== "zh-Hans") return fallback;
  if (segments.length === 2) {
    const query = new URLSearchParams();
    for (const [key, item] of url.searchParams) {
      if (discoverParams.has(key)) query.append(key, item);
    }
    return query.size ? `${root}?${query}` : root;
  }
  if (segments.length === 3 && segments[2] === "library") return fallback;
  if (segments.length === 4 && segments[2] === "projects") {
    let slug: string;
    try {
      slug = decodeURIComponent(segments[3]);
    } catch {
      return fallback;
    }
    if (!slug || slug === "." || slug === ".." || /[/%\\]/.test(slug)) return fallback;
    const anchor = url.hash === "#project-access" ? url.hash : "";
    return `${root}/projects/${encodeURIComponent(slug)}${anchor}`;
  }
  return fallback;
}

export function loginHref(locale: string, next?: string, options?: { register?: boolean; expired?: boolean }): string {
  const query = new URLSearchParams();
  if (next) query.set("next", authDestination(next, locale));
  if (options?.register) query.set("mode", "register");
  if (options?.expired) query.set("session", "expired");
  const path = locale === "en" ? "/en/login" : "/zh-Hans/login";
  return query.size ? `${path}?${query}` : path;
}
