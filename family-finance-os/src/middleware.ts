import { NextResponse, type NextRequest } from "next/server";

const PUBLIC = ["/login", "/register", "/manifest.webmanifest", "/sw.js", "/icons"];

/** בדיקה זולה לנוכחות עוגיית סשן. האימות האמיתי (כולל MFA ושיוך משק בית) מתבצע בשרת ב-requireAuth. */
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (PUBLIC.some((p) => pathname.startsWith(p))) return NextResponse.next();
  if (!req.cookies.get("ffos_session")) {
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    return NextResponse.redirect(new URL("/login", req.url));
  }
  return NextResponse.next();
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
