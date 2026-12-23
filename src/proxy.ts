import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/session-cookie";
import { prisma } from "@/lib/prisma";

const PUBLIC_PATHS = ["/login"];
const CHANGE_PASSWORD_PATH = "/change-password";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const sessionId = request.cookies.get(SESSION_COOKIE)?.value;
  const isPublic = PUBLIC_PATHS.some((p) => pathname === p);

  let hasValidSession = false;
  let mustChangePassword = false;
  if (sessionId) {
    const session = await prisma.session.findUnique({
      where: { id: sessionId },
      include: { user: { select: { mustChangePassword: true } } },
    });
    hasValidSession = !!session && session.expiresAt >= new Date();
    mustChangePassword = hasValidSession && !!session?.user.mustChangePassword;
  }

  if (!hasValidSession && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("next", pathname);
    const response = NextResponse.redirect(url);
    if (sessionId) response.cookies.delete(SESSION_COOKIE);
    return response;
  }

  if (mustChangePassword) {
    if (pathname === CHANGE_PASSWORD_PATH) return NextResponse.next();
    const url = request.nextUrl.clone();
    url.pathname = CHANGE_PASSWORD_PATH;
    url.search = "";
    return NextResponse.redirect(url);
  }

  if (hasValidSession && (isPublic || pathname === CHANGE_PASSWORD_PATH)) {
    const url = request.nextUrl.clone();
    url.pathname = "/inbox";
    url.search = "";
    return NextResponse.redirect(url);
  }

  if (sessionId && !hasValidSession) {
    const response = NextResponse.next();
    response.cookies.delete(SESSION_COOKIE);
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};
