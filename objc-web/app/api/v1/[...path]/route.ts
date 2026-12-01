import type { NextRequest } from "next/server";

// 同源反代：浏览器端只认 /api/v1/*，cookie 才会带上；目标地址在运行时读取，避免构建期写死。
const BASE = process.env.OBJC_API_BASE ?? "http://127.0.0.1:8080";

const HOP_BY_HOP = ["connection", "keep-alive", "transfer-encoding", "upgrade", "content-length", "host"];

async function proxy(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const { path } = await ctx.params;
  const url = new URL(req.url);
  const target = `${BASE}/api/v1/${path.join("/")}${url.search}`;

  const headers = new Headers(req.headers);
  for (const h of HOP_BY_HOP) headers.delete(h);

  const hasBody = !["GET", "HEAD"].includes(req.method);
  const res = await fetch(target, {
    method: req.method,
    headers,
    body: hasBody ? await req.arrayBuffer() : undefined,
    redirect: "manual",
    cache: "no-store",
  });

  const out = new Headers(res.headers);
  for (const h of HOP_BY_HOP) out.delete(h);
  out.delete("content-encoding");

  // 多枚 Set-Cookie 必须逐个转发，否则登录态会丢
  const cookies = res.headers.getSetCookie?.() ?? [];
  if (cookies.length > 0) {
    out.delete("set-cookie");
    for (const c of cookies) out.append("set-cookie", c);
  }

  return new Response(res.body, { status: res.status, headers: out });
}

export const GET = proxy;
export const POST = proxy;
export const PATCH = proxy;
export const PUT = proxy;
export const DELETE = proxy;
export const dynamic = "force-dynamic";
