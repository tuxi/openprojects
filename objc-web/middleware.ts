import { NextResponse, type NextRequest } from "next/server";

const LOCALES = ["zh-Hans", "en"];

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (LOCALES.some((l) => pathname === `/${l}` || pathname.startsWith(`/${l}/`))) {
    return NextResponse.next();
  }
  const preferred = req.headers.get("accept-language")?.startsWith("en") ? "en" : "zh-Hans";
  const url = req.nextUrl.clone();
  url.pathname = `/${preferred}${pathname === "/" ? "" : pathname}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next|api|favicon.ico|robots.txt).*)"],
};
