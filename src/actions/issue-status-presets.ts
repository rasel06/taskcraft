"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { authorize } from "@/lib/auth";
import { isHexColor, isProgress, isProjectStatusCategory, MAX_PROGRESS } from "@/lib/project-status";
import { UserError, reportErrors } from "@/lib/action-result";

// The workspace issue-status preset library and adding presets to a project's
// workflow. Everything here needs the matching "issue_status" grant. Removing,
// reordering and choosing the default within a project use the generic status
// actions in ./statuses.ts.

interface PresetInput {
  name: string;
  color: string;
  category: string;
  // For a status in progress: what projects start with, 0 to 99, or null for automatic.
  progress?: number | null;
}

function assertProgress(progress: number | null) {
  if (progress !== null && !isProgress(progress)) throw new UserError(`Progress goes from 0 to ${MAX_PROGRESS}%`);
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

function validate(input: PresetInput) {
  const name = input.name.trim();
  if (!name) throw new UserError("Status name is required");
  if (name.length > 40) throw new UserError("Status name must be 40 characters or fewer");
  if (!isHexColor(input.color)) throw new UserError("Pick a valid color");
  if (!isProjectStatusCategory(input.category)) throw new UserError("Pick a valid category");
  const progress = input.category === "started" ? (input.progress ?? null) : null;
  assertProgress(progress);
  return { shared: { name, color: input.color.toLowerCase(), category: input.category }, progress };
}

async function assertPresetNameFree(name: string, exceptId?: string) {
  const all = await prisma.issueStatusPreset.findMany({ select: { id: true, name: true } });
  if (all.some((p) => p.id !== exceptId && same(p.name, name))) throw new UserError(`A status named "${name}" already exists`);
}

function revalidate() {
  revalidatePath("/settings/projects/statuses");
  revalidatePath("/", "layout");
}

export const createIssueStatusPreset = reportErrors(async function (input: PresetInput) {
  await authorize({ action: "issue_status.create" });
  const { shared, progress } = validate(input);
  await assertPresetNameFree(shared.name);
  const last = await prisma.issueStatusPreset.findFirst({ orderBy: { position: "desc" }, select: { position: true } });
  const preset = await prisma.issueStatusPreset.create({ data: { ...shared, progress, position: (last?.position ?? -1) + 1 } });
  revalidate();
  return preset;
});

// Edits carry over to every project using the preset; a rename also renames
// the status on those projects' issues. The percentage doesn't: projects keep
// theirs, so a change here never moves the progress of running work.
export const updateIssueStatusPreset = reportErrors(async function (id: string, input: PresetInput) {
  await authorize({ action: "issue_status.update" });
  const { shared: data, progress } = validate(input);
  const before = await prisma.issueStatusPreset.findUnique({ where: { id }, include: { statuses: true } });
  if (!before) throw new UserError("Status not found");
  await assertPresetNameFree(data.name, id);

  const renamed = before.name !== data.name;
  if (renamed) {
    const clash = await prisma.issueStatus.findFirst({
      where: {
        projectId: { in: before.statuses.map((s) => s.projectId) },
        presetId: { not: id },
        name: data.name,
      },
      select: { project: { select: { name: true } } },
    });
    if (clash) throw new UserError(`Project "${clash.project.name}" already has a status named "${data.name}"`);
  }

  await prisma.$transaction(async (tx) => {
    await tx.issueStatusPreset.update({ where: { id }, data: { ...data, progress } });
    for (const status of before.statuses) {
      await tx.issueStatus.update({ where: { id: status.id }, data });
      if (renamed) {
        await tx.issue.updateMany({
          where: { projectId: status.projectId, status: status.name },
          data: { status: data.name },
        });
      }
    }
  });
  revalidate();
});

export const deleteIssueStatusPreset = reportErrors(async function (id: string) {
  const actor = await authorize({ action: "issue_status.delete" });
  const inUse = await prisma.issueStatus.count({ where: { presetId: id } });
  if (inUse > 0) {
    throw new UserError(`Used by ${inUse} project${inUse === 1 ? "" : "s"}. Remove it from their workflows first.`);
  }
  await prisma.$transaction(async (tx) => {
    const preset = await tx.issueStatusPreset.delete({ where: { id } });
    await recordAudit({ action: "status.deleted", actor, target: preset, changes: [{ field: "kind", from: "status preset" }] }, tx);
  });
  revalidate();
});

export const reorderIssueStatusPresets = reportErrors(async function (orderedIds: string[]) {
  await authorize({ action: "issue_status.update" });
  const existing = await prisma.issueStatusPreset.findMany({ select: { id: true } });
  const known = new Set(existing.map((p) => p.id));
  if (orderedIds.length !== known.size || !orderedIds.every((id) => known.has(id))) {
    throw new UserError("Status list is out of date, refresh and try again");
  }
  await prisma.$transaction(
    orderedIds.map((id, position) => prisma.issueStatusPreset.update({ where: { id }, data: { position } })),
  );
  revalidate();
});

export const setIssueStatusPresetPreselected = reportErrors(async function (id: string, preselected: boolean) {
  await authorize({ action: "issue_status.update" });
  await prisma.issueStatusPreset.update({ where: { id }, data: { preselected } });
  revalidate();
});

// Add a preset to a project's workflow, as the last column.
export const addIssueStatusPresetToProject = reportErrors(async function (projectId: string, presetId: string) {
  await authorize({ action: "issue_status.update" });
  await authorize({ action: "project.read", projectId });
  const [preset, project] = await Promise.all([
    prisma.issueStatusPreset.findUnique({ where: { id: presetId } }),
    prisma.project.findUnique({ where: { id: projectId }, select: { id: true } }),
  ]);
  if (!preset) throw new UserError("Status not found");
  if (!project) throw new UserError("Project not found");

  const existing = await prisma.issueStatus.findMany({ where: { projectId }, select: { name: true, presetId: true, position: true } });
  if (existing.some((s) => s.presetId === presetId || same(s.name, preset.name))) {
    throw new UserError(`"${preset.name}" is already in this project`);
  }
  const status = await prisma.issueStatus.create({
    data: {
      projectId,
      presetId,
      name: preset.name,
      color: preset.color,
      category: preset.category,
      position: Math.max(-1, ...existing.map((s) => s.position)) + 1,
      isDefault: existing.length === 0,
      progress: preset.progress,
    },
  });
  revalidate();
  return { id: status.id, progress: status.progress };
});

// How far along issues in a status of this project are, or null for automatic.
export const setIssueStatusProgress = reportErrors(async function (projectId: string, statusId: string, progress: number | null) {
  await authorize({ action: "issue_status.update" });
  await authorize({ action: "project.read", projectId });
  assertProgress(progress);
  const status = await prisma.issueStatus.findFirst({ where: { id: statusId, projectId }, select: { category: true } });
  if (!status) throw new UserError("Status not found");
  if (status.category !== "started") throw new UserError("Only statuses in progress have a percentage to set");
  await prisma.issueStatus.update({ where: { id: statusId }, data: { progress } });
  revalidate();
});
