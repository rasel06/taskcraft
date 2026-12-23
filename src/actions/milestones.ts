"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { requireProjectManage } from "@/lib/auth";

// Milestones follow their project's edit rights.
async function requireMilestoneManage(milestoneId: string) {
  const milestone = await prisma.milestone.findUnique({ where: { id: milestoneId }, select: { projectId: true } });
  if (!milestone) throw new Error("Milestone not found");
  await requireProjectManage(milestone.projectId);
}

export async function addMilestone(projectId: string, input: { name: string; description?: string }) {
  await requireProjectManage(projectId);
  const name = input.name.trim();
  if (!name) throw new Error("Milestone name is required");
  const milestone = await prisma.milestone.create({
    data: { projectId, name, description: input.description?.trim() || null },
  });
  revalidatePath(`/projects/${projectId}`);
  return milestone;
}

export async function updateMilestone(
  milestoneId: string,
  input: { name?: string; description?: string | null },
) {
  await requireMilestoneManage(milestoneId);
  const name = input.name?.trim();
  if (input.name !== undefined && !name) throw new Error("Milestone name is required");
  const milestone = await prisma.milestone.update({
    where: { id: milestoneId },
    data: { name, description: input.description },
  });
  revalidatePath(`/projects/${milestone.projectId}`);
  return milestone;
}

export async function deleteMilestone(milestoneId: string) {
  await requireMilestoneManage(milestoneId);
  const milestone = await prisma.milestone.delete({ where: { id: milestoneId } });
  revalidatePath(`/projects/${milestone.projectId}`);
}
