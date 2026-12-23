import { randomUUID } from "node:crypto";
import { recordAudit } from "@/lib/audit";
import { hashPassword, verifyPassword } from "@/lib/auth";
import { LOCK_MINUTES, MAX_WRONG_PASSWORDS } from "@/lib/login-errors";
import { prisma } from "@/lib/prisma";

// Compared against when there is no real password to check, so an unknown or
// locked account takes as long to answer as any other.
const decoy = hashPassword(randomUUID());

// Counts the attempt before the password is checked. Many attempts sent at the
// same moment therefore can't all slip in under the limit.
async function takeAttempt(userId: string): Promise<"taken" | "last" | "locked"> {
  const now = new Date();
  const unlocked = { id: userId, OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }] };

  const last = await prisma.user.updateMany({
    where: { ...unlocked, failedLogins: { gte: MAX_WRONG_PASSWORDS - 1 } },
    data: { failedLogins: 0, lockedUntil: new Date(now.getTime() + LOCK_MINUTES * 60_000) },
  });
  if (last.count > 0) return "last";

  const taken = await prisma.user.updateMany({
    where: { ...unlocked, failedLogins: { lt: MAX_WRONG_PASSWORDS - 1 } },
    data: { failedLogins: { increment: 1 }, lockedUntil: null },
  });
  return taken.count > 0 ? "taken" : "locked";
}

// The only way a typed password should be checked. A right password clears the
// count; too many wrong ones in a row lock the account for a while, during
// which even the right password is refused.
export async function checkPassword(
  user: { id: string; name: string; passwordHash: string } | null,
  password: string,
): Promise<"ok" | "wrong" | "locked"> {
  const attempt = user ? await takeAttempt(user.id) : "locked";
  if (!user || attempt === "locked") {
    await verifyPassword(password, await decoy);
    return user ? "locked" : "wrong";
  }

  if (await verifyPassword(password, user.passwordHash)) {
    await prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null } });
    return "ok";
  }

  await recordAudit({ action: "login.failed", target: user });
  if (attempt === "last") await recordAudit({ action: "login.locked", target: user });
  return attempt === "last" ? "locked" : "wrong";
}
