"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { authorize } from "@/lib/auth";
import { UserError, reportErrors } from "@/lib/action-result";

export interface CreateCycleInput {
  teamId: string;
  name?: string;
  startDate: string;
  targetDate: string;
}

export const createCycle = reportErrors(async function (input: CreateCycleInput) {
  if (!input.teamId) throw new UserError("Team is required");
  await authorize({ action: "cycle.create", teamId: input.teamId });
  if (!input.startDate || !input.targetDate) throw new UserError("Start and target dates are required");

  const startDate = new Date(input.startDate);
  const targetDate = new Date(input.targetDate);
  if (targetDate <= startDate) throw new UserError("Target date must be after the start date");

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
});

export const updateCycle = reportErrors(async function (
  cycleId: string,
  input: { name?: string | null; startDate?: string; targetDate?: string },
) {
  await authorize({ action: "cycle.update", cycleId });
  const cycle = await prisma.cycle.findUniqueOrThrow({ where: { id: cycleId } });

  const startDate = input.startDate ? new Date(input.startDate) : cycle.startDate;
  const targetDate = input.targetDate ? new Date(input.targetDate) : cycle.targetDate;
  if (targetDate <= startDate) throw new UserError("Target date must be after the start date");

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
});

export const deleteCycle = reportErrors(async function (cycleId: string) {
  const actor = await authorize({ action: "cycle.delete", cycleId });
  const cycle = await prisma.$transaction(async (tx) => {
    const cycle = await tx.cycle.delete({ where: { id: cycleId } });
    await recordAudit({ action: "cycle.deleted", actor, target: { id: cycle.id, name: cycle.name || `Cycle ${cycle.number}` } }, tx);
    return cycle;
  });
  revalidatePath(`/teams/${cycle.teamId}/cycles`);
});
