"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

type Artifact = { id: string; kind: string; filename: string; bytes: number; sha256: string };
type Item = {
  entitlement: {
    id: string;
    scope: string;
    status: string;
    granted_at: string;
    license: { name: string; version: string; resale_allowed: boolean } | null;
  };
  project: { slug: string; title: string; maintenance_status: string; download_blocked: boolean };
  download_state: string;
  artifacts: Artifact[];
};

const STATE_LABEL: Record<string, string> = {
  available: "可下载",
  project_delisted: "项目已下架，权益仍有效",
  release_disabled: "当前不可下载",
  blocked: "下载已被暂停",
};

export function LibraryClient({ locale }: { locale: string }) {
  const zh = locale !== "en";
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [unauthorized, setUnauthorized] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/library?locale=${locale}`, { credentials: "include" });
      if (res.status === 401) {
        setUnauthorized(true);
        return;
      }
      const body = await res.json();
      setItems(body.data ?? []);
    } finally {
      setLoading(false);
    }
  }, [locale]);

  useEffect(() => {
    void load();
  }, [load]);

  async function download(a: Artifact) {
    setBusy(a.id);
    setMsg(null);
    try {
      const res = await fetch("/api/v1/downloads", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ artifact_id: a.id }),
      });
      if (res.status === 401) {
        window.location.href = `/${locale}/login?next=/${locale}/library`;
        return;
      }
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        setMsg(body?.error?.message ?? (zh ? "无法下载" : "Download denied"));
        return;
      }
      window.location.href = body.data.url;
    } finally {
      setBusy(null);
    }
  }

  async function logout() {
    await fetch("/api/v1/auth/logout", { method: "POST", credentials: "include" });
    window.location.href = `/${locale}`;
  }

  if (loading) return <p className="text-[13px] text-ink-400">{zh ? "加载中…" : "Loading…"}</p>;

  if (unauthorized) {
    return (
      <div className="mx-auto max-w-md border border-ink-200 bg-white px-6 py-10 text-center">
        <p className="text-[13px] text-ink-600">{zh ? "请先登录查看已获取的项目" : "Sign in to see your library"}</p>
        <Link
          href={`/${locale}/login?next=/${locale}/library`}
          className="mt-4 inline-block border border-ink-900 bg-ink-900 px-3 py-1.5 text-[12px] text-white"
        >
          {zh ? "登录" : "Sign in"}
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-end justify-between">
        <h1 className="text-[22px] font-medium tracking-tight text-ink-900">{zh ? "我的项目库" : "Library"}</h1>
        <button onClick={logout} className="text-[11px] text-ink-400 underline">
          {zh ? "退出登录" : "Sign out"}
        </button>
      </div>

      {msg ? <p className="border-l-2 border-accent-500 bg-white px-3 py-2 text-[12px] text-accent-600">{msg}</p> : null}

      {items.length === 0 ? (
        <div className="border border-dashed border-ink-200 bg-white px-6 py-14 text-center">
          <p className="text-[13px] text-ink-600">{zh ? "还没有获取任何项目" : "Nothing claimed yet"}</p>
          <Link
            href={`/${locale}`}
            className="mt-4 inline-block border border-ink-900 bg-ink-900 px-3 py-1.5 text-[12px] text-white"
          >
            {zh ? "去发现" : "Discover"}
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {items.map((it) => (
            <div key={it.entitlement.id} className="border border-ink-200 bg-white">
              <div className="flex flex-wrap items-center gap-2 border-b border-ink-200 px-3 py-2">
                <Link href={`/${locale}/projects/${it.project.slug}`} className="text-[14px] font-medium text-ink-900">
                  {it.project.title}
                </Link>
                <span className="tag">{it.entitlement.scope}</span>
                {it.entitlement.license ? (
                  <span className="tag">
                    {it.entitlement.license.name} v{it.entitlement.license.version}
                  </span>
                ) : null}
                <span className="ml-auto text-[11px] text-ink-400">{STATE_LABEL[it.download_state] ?? ""}</span>
              </div>
              <ul className="divide-y divide-ink-100">
                {it.artifacts.length === 0 ? (
                  <li className="px-3 py-4 text-[12px] text-ink-400">{zh ? "该权益暂无文件" : "No files"}</li>
                ) : (
                  it.artifacts.map((a) => (
                    <li key={a.id} className="flex flex-wrap items-center gap-2 px-3 py-2 text-[12px]">
                      <span className="mono text-ink-900">{a.filename}</span>
                      <span className="text-ink-400">{a.kind}</span>
                      <span className="text-ink-400">{(a.bytes / 1024).toFixed(0)}KB</span>
                      <span className="mono text-[10px] text-ink-400">sha {a.sha256.slice(0, 10)}…</span>
                      <button
                        onClick={() => download(a)}
                        disabled={busy === a.id}
                        className="ml-auto border border-ink-900 px-2 py-1 text-[11px] text-ink-900 disabled:opacity-50"
                      >
                        {busy === a.id ? "…" : zh ? "下载" : "Download"}
                      </button>
                    </li>
                  ))
                )}
              </ul>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
