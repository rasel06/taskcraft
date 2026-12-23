"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { getCurrentUser, getSessionUser, hashPassword } from "@/lib/auth";
import { LOCK_MINUTES } from "@/lib/login-errors";
import { checkPassword } from "@/lib/login-guard";
import { passwordProblem } from "@/lib/passwords";

export async function updateProfile(userId: string, input: { name: string; avatarUrl?: string | null }) {
  const currentUser = await getCurrentUser();
  if (!currentUser) throw new Error("Not signed in");
  if (currentUser.id !== userId) throw new Error("You can only edit your own profile");

  const name = input.name.trim();
  if (!name) throw new Error("Name is required");
  await prisma.user.update({
    where: { id: userId },
    data: { name, avatarUrl: input.avatarUrl ?? null },
  });
  revalidatePath("/", "layout");
}

// Also open to someone who must change their password before anything else.
// Problems are returned, not thrown: thrown messages don't reach the browser in
// production.
export async function changeOwnPassword(input: { currentPassword: string; newPassword: string }): Promise<{ error: string | null }> {
  const user = await getSessionUser();
  if (!user) throw new Error("Not signed in");

  const problem = passwordProblem(input.newPassword);
  if (problem) return { error: problem };

  const result = await checkPassword(user, input.currentPassword);
  if (result === "locked") return { error: `Too many wrong passwords. Try again in ${LOCK_MINUTES} minutes` };
  if (result === "wrong") return { error: "Current password is incorrect" };
  if (input.newPassword === input.currentPassword) return { error: "Choose a password you aren't using now" };

  const passwordHash = await hashPassword(input.newPassword);
  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { passwordHash, mustChangePassword: false } }),
    prisma.session.deleteMany({ where: { userId: user.id } }),
    recordAudit({ action: "password.changed", actor: user }),
  ]);
  revalidatePath("/settings/security");
  return { error: null };
}
