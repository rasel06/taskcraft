"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { getCurrentUser, getSessionUser, hashPassword } from "@/lib/auth";
import { LOCK_MINUTES } from "@/lib/login-errors";
import { checkPassword } from "@/lib/login-guard";
import { passwordProblem } from "@/lib/passwords";
import { UserError, reportErrors } from "@/lib/action-result";

export const updateProfile = reportErrors(async function (userId: string, input: { name: string; avatarUrl?: string | null }) {
  const currentUser = await getCurrentUser();
  if (!currentUser) throw new UserError("Not signed in");
  if (currentUser.id !== userId) throw new UserError("You can only edit your own profile");

  const name = input.name.trim();
  if (!name) throw new UserError("Name is required");
  await prisma.user.update({
    where: { id: userId },
    data: { name, avatarUrl: input.avatarUrl ?? null },
  });
  revalidatePath("/", "layout");
});

// Also open to someone who must change their password before anything else.
export const changeOwnPassword = reportErrors(async function (input: { currentPassword: string; newPassword: string }) {
  const user = await getSessionUser();
  if (!user) throw new UserError("Not signed in");

  const problem = passwordProblem(input.newPassword);
  if (problem) throw new UserError(problem);

  const result = await checkPassword(user, input.currentPassword);
  if (result === "locked") throw new UserError(`Too many wrong passwords. Try again in ${LOCK_MINUTES} minutes`);
  if (result === "wrong") throw new UserError("Current password is incorrect");
  if (input.newPassword === input.currentPassword) throw new UserError("Choose a password you aren't using now");

  const passwordHash = await hashPassword(input.newPassword);
  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { passwordHash, mustChangePassword: false } }),
    prisma.session.deleteMany({ where: { userId: user.id } }),
    recordAudit({ action: "password.changed", actor: user }),
  ]);
  revalidatePath("/settings/security");
});
