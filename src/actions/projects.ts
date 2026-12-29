"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { authorize } from "@/lib/auth";
import { dispatchNotification, projectRecipients, appUrl } from "@/lib/notify";
import { getProjectStatuses, getIssueStatusPresets, workflowRowsFromPresets } from "@/lib/data";
import { isProgress, MAX_PROGRESS } from "@/lib/project-status";
import { parseIssueAttachments } from "@/lib/attachments";
import { deleteUpload } from "@/lib/private-uploads";
import { trashedFiles } from "@/lib/trash";
import { pickFields } from "@/lib/utils";
import { formatProjectChanges, type FieldChange } from "@/lib/notify/format";
import {
  projectCreatedMessage,
  projectPublishedMessage,
  projectStatusMessage,
  projectUpdatedMessage,
  memberAddedMessage,
  memberRemovedMessage,
} from "@/lib/notify/templates";
import { UserError, reportErrors } from "@/lib/action-result";

async function assertValidProjectStatus(status: string) {
  const statuses = await getProjectStatuses();
  if (!statuses.some((s) => s.name === status)) throw new UserError(`"${status}" is not a valid project status`);
}

// New projects start on the workspace default status; drafts start on the first
// backlog-type status when one exists.
async function initialProjectStatus(isDraft: boolean) {
  const statuses = await getProjectStatuses();
  const fallback = statuses.find((s) => s.isDefault) ?? statuses[0];
  if (isDraft) return (statuses.find((s) => s.category === "backlog") ?? fallback).name;
  return fallback.name;
}

// Access to a project comes from its team, so its lead and members must be in
// that team; otherwise they'd be listed on a project they can't open.
async function assertInTeam(teamId: string, userIds: string[]) {
  const outside = await prisma.user.findMany({
    where: { id: { in: userIds }, teamMemberships: { none: { teamId } } },
    select: { name: true },
  });
  if (outside.length > 0) {
    throw new UserError(`Add ${outside.map((u) => u.name).join(", ")} to the project's team first`);
  }
}

export interface CreateProjectInput {
  name: string;
  description?: string;
  teamId: string;
  leadId: string;
  memberIds: string[];
  startDate?: string | null;
  targetDate?: string | null;
  priority: string;
  isDraft: boolean;
  milestones: { name: string; description?: string }[];
  // Issue workflow: chosen status presets in column order, and which one new
  // issues start in. Omitted = the presets marked "preselected".
  issueStatusPresetIds?: string[];
  defaultIssueStatusPresetId?: string | null;
  // The percentage of statuses in progress, by preset id: 0 to 99, or null for
  // automatic. Those left out start with the preset's.
  issueStatusProgress?: Record<string, number | null>;
}

export const createProject = reportErrors(async function (input: CreateProjectInput) {
  const name = input.name.trim();
  if (!name) throw new UserError("Project name is required");
  if (!input.teamId) throw new UserError("Team is required");
  if (!input.leadId) throw new UserError("Project lead is required");
  const actor = await authorize({ action: "project.create", teamId: input.teamId });

  await assertInTeam(input.teamId, [input.leadId, ...input.memberIds]);

  const existing = await prisma.project.findFirst({
    where: { teamId: input.teamId, name: { equals: name } },
    select: { id: true },
  });
  if (existing) throw new UserError(`A project named "${name}" already exists in this team`);

  const status = await initialProjectStatus(input.isDraft);

  const presets = await getIssueStatusPresets();
  const byId = new Map(presets.map((p) => [p.id, p]));
  const chosen = input.issueStatusPresetIds
    ? Array.from(new Set(input.issueStatusPresetIds)).map((id) => byId.get(id)).filter((p) => !!p)
    : presets.filter((p) => p.preselected);
  if (chosen.length === 0) throw new UserError("Choose at least one issue status for the project");
  const progressOf = (preset: (typeof chosen)[number]) => {
    const own = input.issueStatusProgress ?? {};
    const progress = Object.hasOwn(own, preset.id) ? own[preset.id] : preset.progress;
    if (progress !== null && !isProgress(progress)) throw new UserError(`Progress goes from 0 to ${MAX_PROGRESS}%`);
    return preset.category === "started" ? progress : null;
  };
  // Nested create under the project supplies projectId itself.
  const workflow = workflowRowsFromPresets("", chosen.map((p) => ({ ...p, progress: progressOf(p) })), input.defaultIssueStatusPresetId).map((row) => ({
    presetId: row.presetId,
    name: row.name,
    color: row.color,
    category: row.category,
    position: row.position,
    isDefault: row.isDefault,
    progress: row.progress,
  }));

  const project = await prisma.project.create({
    data: {
      name,
      description: input.description?.trim() || null,
      teamId: input.teamId,
      leadId: input.leadId,
      creatorId: actor.id,
      priority: input.priority,
      status,
      isDraft: input.isDraft,
      startDate: input.startDate ? new Date(input.startDate) : null,
      targetDate: input.targetDate ? new Date(input.targetDate) : null,
      members: {
        // The creator is not a member, even when they lead the project.
        create: Array.from(new Set([input.leadId, ...input.memberIds]))
          .filter((userId) => userId !== actor.id)
          .map((userId) => ({ userId, role: userId === input.leadId ? "ADMIN" : "MEMBER" })),
      },
      issueStatuses: { create: workflow },
      milestones: {
        create: input.milestones
          .filter((m) => m.name.trim())
          .map((m) => ({ name: m.name.trim(), description: m.description?.trim() || null })),
      },
    },
  });

  revalidatePath("/", "layout");

  const recipients = await projectRecipients(project.id);
  if (recipients.length > 0) {
    await dispatchNotification(
      recipients,
      projectCreatedMessage({ projectName: project.name, actorName: actor.name, url: appUrl(`/projects/${project.id}`) }),
      {
        event: "project_created",
        projectId: project.id,
        actorId: actor.id,
        inbox: (userId) => ({
          kind: "project",
          text: userId === actor.id ? "created the project" : userId === project.leadId ? "made you the lead of the new project" : "added you to the new project",
          subject: project.name,
          href: `/projects/${project.id}`,
        }),
      },
    );
  }

  return project;
});

// Opens a draft up to its whole team. There is no way back to a draft.
export const publishProject = reportErrors(async function (projectId: string) {
  const actor = await authorize({ action: "project.update", projectId });
  const { count } = await prisma.project.updateMany({ where: { id: projectId, isDraft: true }, data: { isDraft: false } });
  if (count === 0) throw new UserError("This project is already published");
  const project = await prisma.project.findUniqueOrThrow({ where: { id: projectId }, select: { name: true } });
  revalidatePath("/", "layout");

  const recipients = await projectRecipients(projectId);
  await dispatchNotification(
    recipients,
    projectPublishedMessage({ projectName: project.name, actorName: actor.name, url: appUrl(`/projects/${projectId}`) }),
    {
      event: "project_published",
      projectId,
      actorId: actor.id,
      inbox: () => ({ kind: "project", text: "published the project", subject: project.name, href: `/projects/${projectId}` }),
    },
  );
});

export const updateProjectStatus = reportErrors(async function (projectId: string, status: string) {
  const actor = await authorize({ action: "project.update", projectId });
  await assertValidProjectStatus(status);
  const before = await prisma.project.findUnique({ where: { id: projectId }, select: { status: true, name: true } });
  const project = await prisma.project.update({ where: { id: projectId }, data: { status } });
  revalidatePath(`/projects/${projectId}`);

  if (before && before.status !== status) {
    const recipients = await projectRecipients(projectId);
    if (recipients.length > 0) {
      await dispatchNotification(
        recipients,
        projectStatusMessage({
          projectName: project.name,
          actorName: actor.name,
          from: before.status,
          to: status,
          url: appUrl(`/projects/${projectId}`),
        }),
        {
          event: "project_status_changed",
          projectId,
          actorId: actor.id,
          inbox: () => ({ kind: "project", text: "updated the project", subject: project.name, body: `Status: ${before.status} → ${status}`, href: `/projects/${projectId}` }),
        },
      );
    }
  }

  return project;
});

const PROJECT_TRACKED_FIELDS = ["name", "description", "status", "priority", "leadId", "startDate", "targetDate"] as const;

export const updateProject = reportErrors(async function (
  projectId: string,
  input: Partial<{
    name: string;
    description: string | null;
    status: string;
    priority: string;
    leadId: string;
    startDate: string | null;
    targetDate: string | null;
  }>,
) {
  const actor = await authorize({ action: "project.update", projectId });
  input = pickFields(input, PROJECT_TRACKED_FIELDS);
  const before = await prisma.project.findUnique({ where: { id: projectId } });
  if (!before) throw new UserError("Project not found");
  if (input.status !== undefined && input.status !== before.status) await assertValidProjectStatus(input.status);

  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) throw new UserError("Project name is required");
    input = { ...input, name };
    const existing = await prisma.project.findFirst({
      where: { teamId: before.teamId, name: { equals: name }, NOT: { id: projectId } },
      select: { id: true },
    });
    if (existing) throw new UserError(`A project named "${name}" already exists in this team`);
  }

  const newLeadId = input.leadId && input.leadId !== before.leadId ? input.leadId : null;
  if (newLeadId) await assertInTeam(before.teamId, [newLeadId]);

  const project = await prisma.$transaction(async (tx) => {
    if (newLeadId) {
      // One lead at a time: the new lead takes over and the old one stays on as
      // a member, except the creator, who never is one.
      await tx.projectMember.updateMany({ where: { projectId, role: "ADMIN" }, data: { role: "MEMBER" } });
      if (before.creatorId) await tx.projectMember.deleteMany({ where: { projectId, userId: before.creatorId } });
      if (newLeadId !== before.creatorId) {
        await tx.projectMember.upsert({
          where: { projectId_userId: { projectId, userId: newLeadId } },
          create: { projectId, userId: newLeadId, role: "ADMIN" },
          update: { role: "ADMIN" },
        });
      }
      const people = await tx.user.findMany({ where: { id: { in: [before.leadId, newLeadId] } }, select: { id: true, name: true } });
      const nameOf = (id: string) => people.find((p) => p.id === id)?.name;
      await recordAudit(
        {
          action: "project.lead_changed",
          actor,
          target: { id: projectId, name: input.name ?? before.name },
          changes: [{ field: "lead", from: nameOf(before.leadId), to: nameOf(newLeadId) }],
        },
        tx,
      );
    }
    return tx.project.update({
      where: { id: projectId },
      data: {
        ...input,
        startDate: input.startDate !== undefined ? (input.startDate ? new Date(input.startDate) : null) : undefined,
        targetDate: input.targetDate !== undefined ? (input.targetDate ? new Date(input.targetDate) : null) : undefined,
      },
    });
  });
  revalidatePath(`/projects/${projectId}`);
  revalidatePath("/roadmaps");

  const changes: FieldChange[] = [];
  for (const field of PROJECT_TRACKED_FIELDS) {
    if (!(field in input)) continue;
    const fromRaw = (before as unknown as Record<string, string | Date | null>)[field];
    const toRaw = (project as unknown as Record<string, string | Date | null>)[field];
    const fromValue = fromRaw instanceof Date ? fromRaw.toISOString() : fromRaw;
    const toValue = toRaw instanceof Date ? toRaw.toISOString() : toRaw;
    if (fromValue === toValue) continue;
    changes.push({ field, from: fromValue ?? null, to: toValue ?? null });
  }

  if (changes.length > 0) {
    const recipients = await projectRecipients(projectId);
    if (recipients.length > 0) {
      const changeText = await formatProjectChanges(changes);
      await dispatchNotification(
        recipients,
        projectUpdatedMessage({
          projectName: project.name,
          actorName: actor.name,
          changeText,
          url: appUrl(`/projects/${projectId}`),
        }),
        {
          event: "project_updated",
          projectId,
          actorId: actor.id,
          inbox: () => ({ kind: "project", text: "updated the project", subject: project.name, body: changeText.plain, href: `/projects/${projectId}` }),
        },
      );
    }
  }

  return project;
});

export const addProjectMember = reportErrors(async function (projectId: string, userId: string) {
  const actor = await authorize({ action: "project.update", projectId });
  const [project, addedUser] = await Promise.all([
    prisma.project.findUnique({ where: { id: projectId }, select: { name: true, teamId: true, creatorId: true } }),
    prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
  ]);
  if (!project) throw new UserError("Project not found");
  if (userId === project.creatorId) throw new UserError(`${addedUser?.name ?? "This person"} created this project, so they can't also be a member`);
  await assertInTeam(project.teamId, [userId]);
  const member = await prisma.projectMember.upsert({
    where: { projectId_userId: { projectId, userId } },
    create: { projectId, userId },
    update: {},
  });
  revalidatePath(`/projects/${projectId}/settings`);

  if (project) {
    const recipients = await projectRecipients(projectId);
    if (recipients.length > 0) {
      await dispatchNotification(
        recipients,
        memberAddedMessage({
          memberName: addedUser?.name ?? "Someone",
          projectName: project.name,
          actorName: actor.name,
          url: appUrl(`/projects/${projectId}/settings`),
        }),
        {
          event: "project_member_added",
          projectId,
          actorId: actor.id,
          inbox: (id) => ({
            kind: "project",
            text: `added ${id === userId ? "you" : (addedUser?.name ?? "someone")} to the project`,
            subject: project.name,
            href: `/projects/${projectId}`,
          }),
        },
      );
    }
  }

  return member;
});

export const removeProjectMember = reportErrors(async function (projectId: string, userId: string) {
  const actor = await authorize({ action: "project.update", projectId });
  if (actor?.id === userId) throw new UserError("You can't remove yourself from a project.");
  const project = await prisma.project.findUnique({ where: { id: projectId }, select: { leadId: true, name: true } });
  if (project?.leadId === userId) throw new UserError("Can't remove the project lead. Assign a new lead first.");

  const recipients = await projectRecipients(projectId);
  const removedUser = recipients.find((u) => u.id === userId);

  await prisma.projectMember.deleteMany({ where: { projectId, userId } });
  revalidatePath(`/projects/${projectId}/settings`);

  if (project && recipients.length > 0) {
    await dispatchNotification(
      recipients,
      memberRemovedMessage({
        memberName: removedUser?.name ?? "A member",
        projectName: project.name,
        actorName: actor.name,
        url: appUrl(`/projects/${projectId}/settings`),
      }),
      {
        event: "project_member_removed",
        projectId,
        actorId: actor.id,
        inbox: (id) => ({
          kind: "project",
          text: `removed ${id === userId ? "you" : (removedUser?.name ?? "a member")} from the project`,
          subject: project.name,
          href: `/projects/${projectId}`,
        }),
      },
    );
  }
});

/**
 * Permanently delete a project and everything under it.
 *
 * Permission: the project's creator, or a role that may delete more widely.
 * Leading a project is not enough on its own.
 *
 * Dependencies: issues (also those in the trash), milestones, members and the issue-workflow rows are
 * removed by the database (onDelete: Cascade). The only things the cascade
 * can't reach are the uploaded files on disk, so their paths are collected
 * before the delete and removed afterwards to avoid orphaning them.
 */
export const deleteProject = reportErrors(async function (projectId: string) {
  const actor = await authorize({ action: "project.delete", projectId });

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: {
      name: true,
      issues: {
        select: {
          attachments: true,
          comments: { select: { attachments: { select: { url: true } } } },
        },
      },
    },
  });
  if (!project) throw new UserError("Project not found");

  // Gather every on-disk file (issue attachments + comment attachments)
  // before the rows that reference them are cascaded away.
  const files: string[] = [];
  for (const issue of project.issues) {
    for (const a of parseIssueAttachments(issue.attachments)) files.push(a.url);
    for (const c of issue.comments) for (const a of c.attachments) files.push(a.url);
  }
  files.push(...(await trashedFiles(projectId)));

  await prisma.$transaction([
    prisma.project.delete({ where: { id: projectId } }),
    recordAudit({
      action: "project.deleted",
      actor,
      target: { id: projectId, name: project.name },
      changes: [{ field: "issues", from: String(project.issues.length) }, { field: "files", from: String(files.length) }],
    }),
  ]);

  await Promise.all(files.map((f) => deleteUpload(f)));

  revalidatePath("/", "layout");
  return { name: project.name, issueCount: project.issues.length, fileCount: files.length };
});
