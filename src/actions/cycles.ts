"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { authorize } from "@/lib/auth";

export interface CreateCycleInput {
  teamId: string;
  name?: string;
  startDate: string;
  targetDate: string;
}

export async function createCycle(input: CreateCycleInput) {
  if (!input.teamId) throw new Error("Team is required");
  await authorize({ action: "cycle.create", teamId: input.teamId });
  if (!input.startDate || !input.targetDate) throw new Error("Start and target dates are required");

  const startDate = new Date(input.startDate);
  const targetDate = new Date(input.targetDate);
  if (targetDate <= startDate) throw new Error("Target date must be after the start date");

  const cycle = await prisma.$transaction(async (tx) => {
    const team = await tx.team.update({
      where: { id: input.teamId },
      data: { cycleCounter: { increment: 1 } },
    });
    return tx.cycle.create({
      data: {
        teamId: input.teamId,
        number: team.cycleCounter,
        name: input.name?.trim() || null,
        startDate,
        targetDate,
      },
    });
  });

  revalidatePath(`/teams/${input.teamId}/cycles`);
  return cycle;
}

export async function updateCycle(
  cycleId: string,
  input: { name?: string | null; startDate?: string; targetDate?: string },
) {
  await authorize({ action: "cycle.update", cycleId });
  const cycle = await prisma.cycle.findUniqueOrThrow({ where: { id: cycleId } });

  const startDate = input.startDate ? new Date(input.startDate) : cycle.startDate;
  const targetDate = input.targetDate ? new Date(input.targetDate) : cycle.targetDate;
  if (targetDate <= startDate) throw new Error("Target date must be after the start date");

  const updated = await prisma.cycle.update({
    where: { id: cycleId },
    data: {
      name: input.name === undefined ? undefined : input.name?.trim() || null,
      startDate,
      targetDate,
    },
  });

  revalidatePath(`/teams/${cycle.teamId}/cycles`);
  return updated;
}

export async function deleteCycle(cycleId: string) {
  const actor = await authorize({ action: "cycle.delete", cycleId });
  const cycle = await prisma.$transaction(async (tx) => {
    const cycle = await tx.cycle.delete({ where: { id: cycleId } });
    await recordAudit({ action: "cycle.deleted", actor, target: { id: cycle.id, name: cycle.name || `Cycle ${cycle.number}` } }, tx);
    return cycle;
  });
  revalidatePath(`/teams/${cycle.teamId}/cycles`);
}
