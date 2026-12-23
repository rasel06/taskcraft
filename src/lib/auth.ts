import { cookies } from "next/headers";
import bcrypt from "bcryptjs";
import { prisma } from "@/lib/prisma";
import { SESSION_COOKIE } from "@/lib/session-cookie";
import { hasGrant, isAllowed, type AccessRequest } from "@/lib/policy";
import { UserError } from "@/lib/action-result";

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export async function hashPassword(password: string) {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string) {
  return bcrypt.compare(password, hash);
}

/**
 * Creates a database session.
 *
 * Cookie creation is intentionally NOT done here.
 * The login Route Handler owns the HTTP response and is responsible
 * for setting the session cookie.
 */
export async function createSession(userId: string) {
  return prisma.session.create({
    data: {
      userId,
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    },
  });
}

/**
 * Destroys the current session and removes the session cookie.
 *
 * This remains a Server Action use-case, so cookies() is appropriate here.
 */
export async function destroySession() {
  const cookieStore = await cookies();

  const sessionId = cookieStore.get(SESSION_COOKIE)?.value;

  if (sessionId) {
    await prisma.session
      .delete({
        where: { id: sessionId },
      })
      .catch(() => {});
  }

  cookieStore.delete(SESSION_COOKIE);
}

// Whoever the session belongs to, even when they still have to choose a new
// password. Only for the change-password page and action; everything else uses
// getCurrentUser().
export async function getSessionUser() {
  const cookieStore = await cookies();

  const sessionId = cookieStore.get(SESSION_COOKIE)?.value;

  if (!sessionId) {
    return null;
  }

  const session = await prisma.session.findUnique({
    where: { id: sessionId },
    include: {
      user: {
        include: {
          role: true,
        },
      },
    },
  });

  if (!session || session.expiresAt < new Date()) {
    if (session) {
      await prisma.session
        .delete({
          where: { id: session.id },
        })
        .catch(() => {});
    }

    return null;
  }

  return session.user;
}

// The signed-in user. Someone who must change their password first counts as
// not signed in, so no page, action or file is open to them until they have.
export async function getCurrentUser() {
  const user = await getSessionUser();
  return user?.mustChangePassword ? null : user;
}

type AuthUser = {
  id: string;
  role?: {
    permissions: string;
  } | null;
} | null;

// The guard for every Server Action: returns the signed-in user when their role
// allows the request (see src/lib/policy.ts), and throws otherwise.
export async function authorize(request: AccessRequest) {
  const user = await getCurrentUser();

  if (!user || !(await isAllowed(user, request))) {
    throw new UserError("You don't have permission to do this");
  }

  return user;
}

export interface IssueEditAccess {
  canEdit: boolean;
  reason: string | null;
}

// "issue.update", with an explanation to show when it is denied.
export async function getIssueEditAccess(issueId: string, user: AuthUser): Promise<IssueEditAccess> {
  if (!user) return { canEdit: false, reason: "Not signed in" };
  if (await isAllowed(user, { action: "issue.update", issueId })) return { canEdit: true, reason: null };

  const issue = await prisma.issue.findUnique({ where: { id: issueId }, select: { creatorId: true } });
  if (!issue) return { canEdit: false, reason: "Issue not found" };
  if (issue.creatorId === user.id && hasGrant(user, "issue.update")) {
    return {
      canEdit: false,
      reason: "The discussion has started, so only the project/team lead or an admin can edit this issue now.",
    };
  }
  return {
    canEdit: false,
    reason: "Only the issue's creator (before others join the discussion), the project/team lead or an admin can edit this issue.",
  };
}
