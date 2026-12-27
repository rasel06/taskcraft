"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/auth";
import { UserError, reportErrors } from "@/lib/action-result";
import { trashWhere } from "@/lib/policy";
import { prisma } from "@/lib/prisma";
import { deleteForGood, restoreFromTrash } from "@/lib/trash";

async function authorizeTrash(issueId: string) {
  const user = await getCurrentUser();
  if (!user) throw new UserError("Not signed in");
  if ((await prisma.trashedIssue.count({ where: { id: String(issueId), AND: trashWhere(user) } })) === 0) {
    throw new UserError("This issue isn't in the trash, or you don't have permission to manage it there");
  }
  return user;
}

export const restoreIssue = reportErrors(async function (issueId: string) {
  const result = await restoreFromTrash(issueId, await authorizeTrash(issueId));
  revalidatePath("/", "layout");
  return result;
});

export const purgeIssue = reportErrors(async function (issueId: string) {
  await deleteForGood(issueId, await authorizeTrash(issueId));
  revalidatePath("/trash");
});
