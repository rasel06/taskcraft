"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { authorize } from "@/lib/auth";
import { UserError, reportErrors } from "@/lib/action-result";

export const addMilestone = reportErrors(async function (projectId: string, input: { name: string; description?: string }) {
  await authorize({ action: "milestone.create", projectId });
  const name = input.name.trim();
  if (!name) throw new UserError("Milestone name is required");
  const milestone = await prisma.milestone.create({
    data: { projectId, name, description: input.description?.trim() || null },
  });
  revalidatePath(`/projects/${projectId}`);
  return milestone;
});

export const updateMilestone = reportErrors(async function (
  milestoneId: string,
  input: { name?: string; description?: string | null },
) {
  await authorize({ action: "milestone.update", milestoneId });
  const name = input.name?.trim();
  if (input.name !== undefined && !name) throw new UserError("Milestone name is required");
  const milestone = await prisma.milestone.update({
    where: { id: milestoneId },
    data: { name, description: input.description },
  });
  revalidatePath(`/projects/${milestone.projectId}`);
  return milestone;
});

export const deleteMilestone = reportErrors(async function (milestoneId: string) {
  const actor = await authorize({ action: "milestone.delete", milestoneId });
  const milestone = await prisma.$transaction(async (tx) => {
    const milestone = await tx.milestone.delete({ where: { id: milestoneId } });
    await recordAudit({ action: "milestone.deleted", actor, target: milestone }, tx);
    return milestone;
  });
  revalidatePath(`/projects/${milestone.projectId}`);
});
