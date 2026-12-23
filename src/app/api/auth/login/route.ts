import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { createSession } from "@/lib/auth";
import { checkPassword } from "@/lib/login-guard";
import { isCommonPassword } from "@/lib/passwords";
import { SESSION_COOKIE } from "@/lib/session-cookie";
import { LOGIN_ERRORS, type LoginErrorCode } from "@/lib/login-errors";

const HOME_PATH = "/inbox";

function isSecureCookieEnabled() {
  return process.env.SESSION_COOKIE_SECURE === "true";
}

function getAppUrl() {
  const appUrl = process.env.APP_URL;

  if (!appUrl) {
    throw new Error("APP_URL is not configured");
  }

  return appUrl.replace(/\/$/, "");
}

// The login form submits with fetch and asks for JSON; a plain form POST (no
// JavaScript) gets redirects instead, so both paths show a proper message
// rather than a raw API response.
function wantsJson(request: Request) {
  return request.headers.get("accept")?.includes("application/json") ?? false;
}

function fail(request: Request, code: LoginErrorCode, status: number) {
  if (wantsJson(request)) {
    return NextResponse.json({ error: LOGIN_ERRORS[code], code }, { status });
  }
  return NextResponse.redirect(new URL(`/login?error=${code}`, getAppUrl()), 303);
}

export async function POST(request: Request) {
  try {
    const formData = await request.formData();

    const email = String(formData.get("email") ?? "")
      .trim()
      .toLowerCase();

    const password = String(formData.get("password") ?? "");

    if (!email || !password) {
      return fail(request, "missing_fields", 400);
    }

    const user = await prisma.user.findUnique({
      where: {
        email,
      },
    });

    // Same response for an unknown email, a wrong password and a locked
    // account, so the form doesn't reveal which accounts exist.
    if ((await checkPassword(user, password)) !== "ok" || !user) {
      return fail(request, "invalid_credentials", 401);
    }

    // Covers accounts still on the password they were seeded with.
    if (isCommonPassword(password) && !user.mustChangePassword) {
      await prisma.user.update({ where: { id: user.id }, data: { mustChangePassword: true } });
    }

    const session = await createSession(user.id);
    await recordAudit({ action: "login.succeeded", actor: user });

    const response = wantsJson(request)
      ? NextResponse.json({ redirectTo: HOME_PATH })
      : NextResponse.redirect(new URL(HOME_PATH, getAppUrl()), 303);

    response.cookies.set({
      name: SESSION_COOKIE,
      value: session.id,
      httpOnly: true,
      secure: isSecureCookieEnabled(),
      sameSite: "lax",
      path: "/",
      expires: session.expiresAt,
    });

    return response;
  } catch (error) {
    console.error("Login failed:", error);

    return fail(request, "server_error", 500);
  }
}
