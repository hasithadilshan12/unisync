import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE_NAME } from "@/lib/constants";

/**
 * Optimistic auth redirects based on session-cookie presence only.
 * Real session validation and role checks always happen server-side in
 * layouts/pages and in every API route handler.
 *
 * Note: we never redirect away from /login just because a cookie is present.
 * A stale or revoked cookie (expired session, password reset, re-seeded
 * database) must be able to reach the sign-in page, otherwise /dashboard
 * would bounce back to /login?expired=1 forever. The login page validates the
 * session itself and redirects signed-in users to their workspace.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const hasCookie = Boolean(request.cookies.get(SESSION_COOKIE_NAME)?.value);

  if (!hasCookie && pathname !== "/login") {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    if (pathname !== "/" && pathname !== "/dashboard") {
      url.searchParams.set("next", pathname + search);
    }
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    // Everything except API routes, static assets, templates and files with extensions.
    "/((?!api|_next/static|_next/image|favicon.ico|templates/|.*\\..*).*)",
  ],
};
