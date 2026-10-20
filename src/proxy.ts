import { NextResponse, type NextRequest } from "next/server";

/**
 * Optimistic sign-in check (Next 16 proxy, formerly middleware): a page request without a session cookie goes to the
 * login page. It cannot tell a valid session from a stale one; every API route checks the session for real.
 */
export function proxy(req: NextRequest) {
  if (req.cookies.get("h3v_session")?.value) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = `?next=${encodeURIComponent(req.nextUrl.pathname + req.nextUrl.search)}`;
  return NextResponse.redirect(url);
}

export const config = { matcher: ["/((?!api|_next/static|_next/image|favicon.ico|login|setup|invite).*)"] };
