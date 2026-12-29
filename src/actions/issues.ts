"use server";

import { writeFile, mkdir } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { revalidatePath } from "next/cache";

import { prisma } from "@/lib/prisma";

import {
  authorize,
  getCurrentUser,
  getIssueEditAccess,
} from "@/lib/auth";

import { hasGrant, isAllowed } from "@/lib/policy";

import {
  isAllowedAttachment,
  MAX_ATTACHMENT_SIZE,
  parseIssueAttachments,
  serializeIssueAttachments,
  type IssueAttachment,
} from "@/lib/attachments";

import { dispatchNotification, issueRecipients, appUrl, type NotifiableUser } from "@/lib/notify";
import type { NotificationKind } from "@/lib/notify/kinds";

import { getIssueStatuses, getIssueStatusLookup, getActivityReferenceNames } from "@/lib/data";
import { isProgress, MAX_PROGRESS } from "@/lib/project-status";

import { cleanLabels } from "@/lib/label-names";
import { formatDay, fromDay, isDay, toDay } from "@/lib/due-dates";
import { parseLabels, sameName } from "@/lib/labels";
import { MAX_BULK_ISSUES, type BulkChange, type BulkResult } from "@/lib/bulk-edit";
import { PRIORITIES } from "@/lib/constants";

import { formatIssueChanges, type FieldChange } from "@/lib/notify/format";

import {
  issueCreatedMessage,
  issueUpdatedMessage,
  issuesUpdatedMessage,
} from "@/lib/notify/templates";

import { blockerProblem, lockLinks, MAX_BLOCKERS, parentProblem } from "@/lib/issue-links";
import { deleteUpload } from "@/lib/private-uploads";
import { moveToTrash } from "@/lib/trash";
import { assertUnclaimedUploads } from "@/lib/attachment-claims";
import { pickFields } from "@/lib/utils";
import { UserError, reportErrors } from "@/lib/action-result";

export interface CreateIssueInput {
  title: string;
  description?: string;
  status: string;
  priority: string;
  assigneeIds?: string[];
  projectId: string;
  milestoneId?: string | null;
  cycleId?: string | null;
  labels?: string[];
  attachments?: IssueAttachment[];
  // "YYYY-MM-DD"
  dueDate?: string | null;
  // Makes it a subtask of this issue.
  parentId?: string | null;
}

const ISSUE_UPLOAD_PREFIX = "issues/";

// Only keep attachments that point at files we stored ourselves.
function sanitizeAttachments(
  attachments: IssueAttachment[] | undefined,
): IssueAttachment[] {
  return parseIssueAttachments(JSON.stringify(attachments ?? [])).filter(
    (a) => a.url.startsWith(ISSUE_UPLOAD_PREFIX) && !a.url.includes(".."),
  );
}

function attachmentNames(raw: string): string | null {
  return (
    parseIssueAttachments(raw)
      .map((a) => a.fileName)
      .join(", ") || null
  );
}

// Resolve a requested status against the project's own workflow.
// An empty value falls back to that project's default status;
// unknown names are rejected.
async function resolveIssueStatus(
  projectId: string,
  status: string | undefined,
) {
  const statuses = await getIssueStatuses(projectId);

  if (!status) {
    return (statuses.find((s) => s.isDefault) ?? statuses[0]).name;
  }

  if (!statuses.some((s) => s.name === status)) {
    throw new UserError(`"${status}" is not a status in this project`);
  }

  return status;
}

function parseDueDate(day: string | null | undefined): Date | null {
  if (!day) return null;
  if (!isDay(day)) throw new UserError("Pick a valid due date");
  return fromDay(day);
}

/**
 * Upload an issue attachment to the private upload directory.
 *
 * Physical location:
 *   ${UPLOAD_DIR}/issues/<uuid>.<extension>
 *
 * Database value:
 *   issues/<uuid>.<extension>
 */
export const uploadIssueAttachment = reportErrors(async function (
  projectId: string,
  formData: FormData,
): Promise<IssueAttachment> {
  const user = await getCurrentUser();

  if (!user) {
    throw new UserError("Not signed in");
  }

  // Used both for new issues and for adding files to existing ones; saving the
  // issue then checks the exact permission.
  const mayAttach =
    (await isAllowed(user, { action: "issue.create", projectId })) ||
    (hasGrant(user, "issue.update") && (await isAllowed(user, { action: "project.read", projectId })));

  if (!mayAttach) {
    throw new UserError("You don't have access to this project");
  }

  const file = formData.get("file");

  if (!(file instanceof File)) {
    throw new UserError("No file provided");
  }

  if (file.size === 0) {
    throw new UserError("File is empty");
  }

  if (file.size > MAX_ATTACHMENT_SIZE) {
    throw new UserError("File is too large (max 10MB)");
  }

  if (!isAllowedAttachment(file.name)) {
    throw new UserError("Unsupported file type");
  }

  const bytes = Buffer.from(await file.arrayBuffer());

  const ext = path.extname(file.name).toLowerCase();

  const storedName = `${randomUUID()}${ext}`;

  const uploadDir = path.join(
    process.env.UPLOAD_DIR ?? "/app/uploads",
    "issues",
  );

  await mkdir(uploadDir, {
    recursive: true,
  });

  await writeFile(path.join(uploadDir, storedName), bytes);

  return {
    fileName: file.name,
    fileType: file.type || "application/octet-stream",
    fileSize: file.size,
    url: `${ISSUE_UPLOAD_PREFIX}${storedName}`,
  };
});

// Assignees must be in the project's team, and in the project itself while it is a
// draft, or they couldn't open the issue. Its
// milestone and cycle must belong to the same project and team.
async function assertIssueLinks(
  project: { id: string; teamId: string },
  links: { assigneeIds: string[]; milestoneId?: string | null; cycleId?: string | null },
) {
  const [outside, notInDraft, milestone, cycle] = await Promise.all([
    prisma.user.findMany({
      where: { id: { in: links.assigneeIds }, teamMemberships: { none: { teamId: project.teamId } } },
      select: { name: true },
    }),
    prisma.user.findMany({
      where: {
        id: { in: links.assigneeIds },
        projectMemberships: { none: { projectId: project.id } },
        projectsCreated: { none: { id: project.id } },
        projectsLed: { none: { id: project.id } },
      },
      select: { name: true },
    }),
    links.milestoneId ? prisma.milestone.count({ where: { id: links.milestoneId, projectId: project.id } }) : 1,
    links.cycleId ? prisma.cycle.count({ where: { id: links.cycleId, teamId: project.teamId } }) : 1,
  ]);
  if (outside.length > 0) {
    throw new UserError(`Add ${outside.map((u) => u.name).join(", ")} to the project's team before assigning issues`);
  }
  if (notInDraft.length > 0 && (await prisma.project.count({ where: { id: project.id, isDraft: true } })) > 0) {
    throw new UserError(`This project is a draft. Add ${notInDraft.map((u) => u.name).join(", ")} to the project before assigning issues`);
  }
  if (!milestone) throw new UserError("That milestone belongs to another project");
  if (!cycle) throw new UserError("That cycle belongs to another team");
}

export const createIssue = reportErrors(async function (input: CreateIssueInput) {
  const title = input.title.trim();

  if (!title) {
    throw new UserError("Issue title is required");
  }

  if (!input.projectId) {
    throw new UserError("Project is required");
  }

  const user = await getCurrentUser();

  if (!user) {
    throw new UserError("Not signed in");
  }

  const assigneeIds = Array.from(new Set(input.assigneeIds ?? []));

  const project = await prisma.project.findUnique({
    where: {
      id: input.projectId,
    },
  });

  if (!project) {
    throw new UserError("Project not found");
  }

  if (!(await isAllowed(user, { action: "issue.create", projectId: project.id }))) {
    throw new UserError("You don't have permission to create issues in this project");
  }

  await assertIssueLinks(project, { assigneeIds, milestoneId: input.milestoneId, cycleId: input.cycleId });

  await assertUnclaimedUploads("issues", sanitizeAttachments(input.attachments).map((a) => a.url));

  const status = await resolveIssueStatus(input.projectId, input.status);

  const dueDate = parseDueDate(input.dueDate);

  const labels = await cleanLabels(input.labels ?? []);

  const parentId = input.parentId || null;

  const issue = await prisma.$transaction(async (tx) => {
    if (parentId) {
      await lockLinks(tx);
      const problem = await parentProblem(tx, { projectId: project.id }, parentId);
      if (problem) throw new UserError(problem);
    }

    const team = await tx.team.update({
      where: {
        id: project.teamId,
      },
      data: {
        issueCounter: {
          increment: 1,
        },
      },
    });

    const created = await tx.issue.create({
      data: {
        id: `${team.identifier}-${team.issueCounter}`,
        number: team.issueCounter,

        title,

        description: input.description?.trim() || null,

        status,

        priority: input.priority,

        creatorId: user.id || null,

        projectId: input.projectId,

        milestoneId: input.milestoneId || null,

        cycleId: input.cycleId || null,

        dueDate,

        parentId,

        labels,

        attachments: serializeIssueAttachments(
          sanitizeAttachments(input.attachments),
        ),

        assignees: {
          create: assigneeIds.map((userId) => ({
            userId,
          })),
        },
      },
    });

    await tx.issueActivity.create({
      data: {
        issueId: created.id,

        field: "created",

        fromValue: null,

        toValue: created.status,

        userId: user.id || null,
      },
    });

    if (parentId) {
      await tx.issueActivity.create({
        data: { issueId: parentId, field: "subtask_added", toValue: created.id, userId: user.id },
      });
    }

    return created;
  });

  revalidatePath("/", "layout");

  const recipients = await issueRecipients(input.projectId, assigneeIds);

  if (recipients.length > 0) {
    await dispatchNotification(
      recipients,

      issueCreatedMessage({
        issueId: issue.id,
        title: issue.title,
        projectName: project.name,
        actorName: user.name ?? "someone",
        url: appUrl(`/projects/${project.id}?issue=${issue.id}`),
      }),

      {
        event: "issue_created",
        issueId: issue.id,
        projectId: project.id,
        actorId: user.id,
        inbox: (userId) => {
          const assigned = assigneeIds.includes(userId) && userId !== user.id;
          return {
            kind: assigned ? "assigned" : userId === user.id ? "issue" : "project",
            text: assigned ? "assigned you to the new issue" : "created",
            subject: `${issue.id} ${issue.title}`,
            href: `/projects/${project.id}?issue=${encodeURIComponent(issue.id)}`,
          };
        },
      },
    );
  }

  return issue;
});

const TRACKED_FIELDS = [
  "title",
  "description",
  "status",
  "priority",
  "milestoneId",
  "cycleId",
  "labels",
  "dueDate",
  "parentId",
  "progress",
] as const;

/**
 * Determine which physical attachment files were
 * removed from an issue.
 *
 * Example:
 *
 * Before:
 *   issues/a.jpg
 *   issues/b.pdf
 *
 * After:
 *   issues/a.jpg
 *
 * Result:
 *   issues/b.pdf
 */
function removedAttachmentPaths(
  beforeRaw: string,
  afterAttachments: IssueAttachment[],
): string[] {
  const before = parseIssueAttachments(beforeRaw);

  const after = sanitizeAttachments(afterAttachments);

  const afterPaths = new Set(after.map((attachment) => attachment.url));

  return before
    .map((attachment) => attachment.url)
    .filter((url) => !afterPaths.has(url));
}

const ISSUE_EDITABLE_FIELDS = [
  "title",
  "description",
  "status",
  "priority",
  "assigneeIds",
  "milestoneId",
  "cycleId",
  "labels",
  "attachments",
  "dueDate",
  "parentId",
  "progress",
  "addBlockerId",
  "removeBlockerId",
] as const;

type CurrentUser = Awaited<ReturnType<typeof getCurrentUser>>;

type IssueChanges = Partial<{
  title: string;
  description: string | null;
  status: string;
  priority: string;
  assigneeIds: string[];
  milestoneId: string | null;
  cycleId: string | null;
  labels: string[];
  attachments: IssueAttachment[];
  dueDate: string | null;
  parentId: string | null;
  // 0 to 99, or null for automatic.
  progress: number | null;
  // One at a time, so two people adding blockers don't undo each other.
  addBlockerId: string;
  removeBlockerId: string;
}>;

export const updateIssue = reportErrors(async function (
  issueId: string,
  input: IssueChanges,
) {
  return saveIssue(await getCurrentUser(), issueId, input);
});

// Who to tell in chat about one issue of a bulk edit, and why.
interface ChatNews {
  projectId: string;
  issueId: string;
  recipients: { user: NotifiableUser; kind: NotificationKind }[];
}

// With `chatNews`, chat messages are collected there instead of being sent.
async function saveIssue(
  user: CurrentUser,
  issueId: string,
  input: IssueChanges,
  chatNews?: ChatNews[],
) {
  input = pickFields(input, ISSUE_EDITABLE_FIELDS);

  const before = await prisma.issue.findUnique({
    where: {
      id: issueId,
    },

    include: {
      assignees: true,

      project: {
        select: {
          teamId: true,
        },
      },
    },
  });

  if (!before) {
    throw new UserError("Issue not found");
  }

  const access = await getIssueEditAccess(issueId, user);

  if (!access.canEdit) {
    // Cycle planning (moving issues in/out
    // of a cycle) is open to whoever may
    // edit that cycle.
    const cycleOnly = Object.keys(input).every((key) => key === "cycleId");

    const cycleId = input.cycleId ?? before.cycleId;

    const mayPlan =
      cycleOnly &&
      !!cycleId &&
      (await isAllowed(user, { action: "cycle.update", cycleId })) &&
      (await isAllowed(user, { action: "project.read", projectId: before.projectId }));

    if (!mayPlan) {
      throw new UserError(access.reason ?? "You can't edit this issue");
    }
  }

  if (input.status !== undefined && input.status !== before.status) {
    await resolveIssueStatus(before.projectId, input.status);
  }

  // Only an issue in progress has a percentage of its own. It is kept between
  // such statuses, and dropped with any other change of status.
  const isStarted = async (status: string) => (await getIssueStatusLookup([before.projectId]))(before.projectId, status)?.category === "started";
  const newStatus = input.status !== undefined && input.status !== before.status ? input.status : null;
  if (input.progress !== undefined && input.progress !== null) {
    if (!isProgress(input.progress)) throw new UserError(`Progress goes from 0 to ${MAX_PROGRESS}%`);
    if (!(await isStarted(newStatus ?? before.status))) throw new UserError("Only issues in progress can have a percentage of their own");
  }
  const dropProgress =
    input.progress === undefined && before.progress !== null && newStatus !== null && !((await isStarted(before.status)) && (await isStarted(newStatus)));

  if (input.title !== undefined) {
    const title = input.title.trim();
    if (!title) throw new UserError("Issue title is required");
    input = { ...input, title };
  }

  const { labels, assigneeIds, attachments, dueDate, addBlockerId, removeBlockerId, ...rest } = input;

  if (rest.parentId !== undefined) rest.parentId = rest.parentId || null;

  if (addBlockerId) {
    // Doesn't tell issues that are missing from those the user can't open.
    const blocker = await prisma.issue.findUnique({ where: { id: addBlockerId }, select: { projectId: true } });
    if (!blocker || !(await isAllowed(user, { action: "project.read", projectId: blocker.projectId }))) {
      throw new UserError("Issue not found");
    }
  }

  const alreadyAssigned = new Set(before.assignees.map((a) => a.userId));

  await assertIssueLinks(
    { id: before.projectId, teamId: before.project.teamId },
    {
      assigneeIds: (assigneeIds ?? []).filter((id) => !alreadyAssigned.has(id)),
      milestoneId: input.milestoneId,
      cycleId: input.cycleId,
    },
  );

  if (attachments !== undefined) {
    // Files already on this issue may stay; newly added ones must be unused.
    const existing = new Set(parseIssueAttachments(before.attachments).map((a) => a.url));
    const added = sanitizeAttachments(attachments).map((a) => a.url).filter((url) => !existing.has(url));
    await assertUnclaimedUploads("issues", added);
  }

  const data: Record<string, unknown> = {
    ...rest,
  };

  if (dueDate !== undefined) {
    data.dueDate = parseDueDate(dueDate);
  }

  if (labels !== undefined) {
    data.labels = await cleanLabels(labels);
  }

  if (attachments !== undefined) {
    data.attachments = serializeIssueAttachments(
      sanitizeAttachments(attachments),
    );
  }

  const changes: FieldChange[] = [];

  const beforeAssigneeIds = before.assignees.map((assignee) => assignee.userId);

  /*
   * Determine attachment files that will
   * become unused before changing the DB.
   *
   * We only delete them after the transaction
   * succeeds.
   */
  const removedFiles =
    attachments !== undefined
      ? removedAttachmentPaths(before.attachments, attachments)
      : [];

  const issue = await prisma.$transaction(async (tx) => {
    if (rest.parentId !== undefined || addBlockerId || removeBlockerId) await lockLinks(tx);

    if (rest.parentId && rest.parentId !== before.parentId) {
      const problem = await parentProblem(tx, before, rest.parentId);
      if (problem) throw new UserError(problem);
    }

    const updated = await tx.issue.update({
      where: {
        id: issueId,
      },

      // Dropping it isn't listed as a change: the status says it already.
      data: dropProgress ? { ...data, progress: null } : data,
    });

    const text = (progress: number | null) => (progress === null ? null : String(progress));
    const tracked = { ...before, dueDate: toDay(before.dueDate), progress: text(before.progress) };
    const trackedAfter = { ...updated, dueDate: toDay(updated.dueDate), progress: text(updated.progress) };

    for (const field of TRACKED_FIELDS) {
      const fromValue: string | null = tracked[field];

      const toValue: string | null = trackedAfter[field];

      if (fromValue === toValue || !(field in data)) {
        continue;
      }

      changes.push({
        field,
        from: fromValue ?? null,
        to: toValue ?? null,
      });

      await tx.issueActivity.create({
        data: {
          issueId,

          field,

          fromValue: fromValue ?? null,

          toValue: toValue ?? null,

          userId: user?.id || null,
        },
      });
    }

    if ("parentId" in data && before.parentId !== updated.parentId) {
      const userId = user?.id || null;
      if (before.parentId) {
        await tx.issueActivity.create({ data: { issueId: before.parentId, field: "subtask_removed", toValue: issueId, userId } });
      }
      if (updated.parentId) {
        await tx.issueActivity.create({ data: { issueId: updated.parentId, field: "subtask_added", toValue: issueId, userId } });
      }
    }

    if (addBlockerId || removeBlockerId) {
      const blockers = async () =>
        (await tx.issueBlock.findMany({ where: { blockedId: issueId }, orderBy: { blockerId: "asc" } })).map((b) => b.blockerId);
      const blockersBefore = await blockers();
      if (removeBlockerId) await tx.issueBlock.deleteMany({ where: { blockedId: issueId, blockerId: removeBlockerId } });
      if (addBlockerId && !blockersBefore.includes(addBlockerId)) {
        const problem = await blockerProblem(tx, issueId, addBlockerId);
        if (problem) throw new UserError(problem);
        if (blockersBefore.length >= MAX_BLOCKERS) throw new UserError(`An issue can wait for up to ${MAX_BLOCKERS} others`);
        await tx.issueBlock.create({ data: { blockedId: issueId, blockerId: addBlockerId } });
      }
      const change = { from: blockersBefore.join(",") || null, to: (await blockers()).join(",") || null };
      if (change.from !== change.to) {
        changes.push({ field: "blockedBy", ...change });
        await tx.issueActivity.create({
          data: { issueId, field: "blockedBy", fromValue: change.from, toValue: change.to, userId: user?.id || null },
        });
      }
    }

    if (
      attachments !== undefined &&
      before.attachments !== updated.attachments
    ) {
      const fromValue = attachmentNames(before.attachments);

      const toValue = attachmentNames(updated.attachments);

      changes.push({
        field: "attachments",

        from: fromValue,

        to: toValue,
      });

      await tx.issueActivity.create({
        data: {
          issueId,

          field: "attachments",

          fromValue,

          toValue,

          userId: user?.id || null,
        },
      });
    }

    if (assigneeIds !== undefined) {
      const nextIds = Array.from(new Set(assigneeIds));

      const beforeSet = new Set(beforeAssigneeIds);

      const nextSet = new Set(nextIds);

      if (user && beforeSet.has(user.id) && !nextSet.has(user.id)) {
        throw new UserError("You can't unassign yourself from an issue.");
      }

      const sameSet =
        beforeSet.size === nextSet.size &&
        beforeAssigneeIds.every((id) => nextSet.has(id));

      if (!sameSet) {
        await tx.issueAssignee.deleteMany({
          where: {
            issueId,
          },
        });

        if (nextIds.length > 0) {
          await tx.issueAssignee.createMany({
            data: nextIds.map((userId) => ({
              issueId,
              userId,
            })),
          });
        }

        changes.push({
          field: "assignees",

          from: beforeAssigneeIds.join(",") || null,

          to: nextIds.join(",") || null,
        });

        await tx.issueActivity.create({
          data: {
            issueId,

            field: "assignees",

            fromValue: beforeAssigneeIds.join(",") || null,

            toValue: nextIds.join(",") || null,

            userId: user?.id || null,
          },
        });
      }
    }

    return updated;
  });

  /*
   * The database update succeeded.
   *
   * It is now safe to remove physical files that
   * are no longer referenced by the issue.
   */
  if (removedFiles.length > 0) {
    await Promise.all(removedFiles.map((file) => deleteUpload(file)));
  }

  revalidatePath("/", "layout");

  if (changes.length > 0) {
    const finalAssigneeIds =
      assigneeIds !== undefined
        ? Array.from(new Set(assigneeIds))
        : beforeAssigneeIds;

    const recipients = await issueRecipients(issue.projectId, finalAssigneeIds);

    if (recipients.length > 0) {
      const changeText = await formatIssueChanges(changes);
      // Progress changes often, so on its own it is only told in the Inbox.
      const quietly = changes.every((c) => c.field === "progress");

      const newsFor = (userId: string) => {
        const isAssignee = finalAssigneeIds.includes(userId);
        const assigned = isAssignee && !alreadyAssigned.has(userId) && userId !== user?.id;
        const kind: NotificationKind = assigned ? "assigned" : isAssignee || userId === issue.creatorId ? "issue" : "project";
        return { assigned, kind };
      };

      if (!quietly) chatNews?.push({
        projectId: issue.projectId,
        issueId: issue.id,
        recipients: recipients.map((r) => ({ user: r, kind: newsFor(r.id).kind })),
      });

      await dispatchNotification(
        recipients,

        issueUpdatedMessage({
          issueId: issue.id,

          actorName: user?.name ?? "someone",

          changeText,

          url: appUrl(`/projects/${issue.projectId}?issue=${issue.id}`),
        }),

        {
          event: "issue_updated",

          issueId: issue.id,

          projectId: issue.projectId,

          actorId: user?.id ?? null,

          inboxOnly: [issue.creatorId],

          inbox: (userId) => {
            const { assigned, kind } = newsFor(userId);
            return {
              kind,
              text: assigned ? "assigned you to" : "updated",
              subject: `${issue.id} ${issue.title}`,
              body: assigned ? null : changeText.plain,
              href: `/projects/${issue.projectId}?issue=${encodeURIComponent(issue.id)}`,
            };
          },
        },

        chatNews || quietly ? { only: "inbox" } : undefined,
      );
    }
  }

  return issue;
}

function cleanIds(ids: string[]): string[] {
  if (!Array.isArray(ids) || ids.length === 0 || ids.some((id) => typeof id !== "string")) {
    throw new UserError("Select at least one issue");
  }
  const unique = [...new Set(ids)];
  if (unique.length > MAX_BULK_ISSUES) {
    throw new UserError(`You can change up to ${MAX_BULK_ISSUES} issues at once`);
  }
  return unique;
}

// The people who can be assigned to every one of these issues.
export const getBulkAssignees = reportErrors(async function (issueIds: string[]) {
  const user = await getCurrentUser();
  if (!user) throw new UserError("Not signed in");

  const projects = await prisma.project.findMany({
    where: { issues: { some: { id: { in: cleanIds(issueIds) } } } },
    select: { id: true, teamId: true, isDraft: true },
  });
  if (projects.length === 0) throw new UserError("Issue not found");
  for (const { id } of projects) {
    if (!(await isAllowed(user, { action: "project.read", projectId: id }))) {
      throw new UserError("You don't have access to these issues");
    }
  }

  // The same rules as in assertIssueLinks().
  return prisma.user.findMany({
    where: {
      AND: projects.flatMap(({ id, teamId, isDraft }) => [
        { teamMemberships: { some: { teamId } } },
        ...(isDraft
          ? [{ OR: [{ projectMemberships: { some: { projectId: id } } }, { projectsCreated: { some: { id } } }, { projectsLed: { some: { id } } }] }]
          : []),
      ]),
    },
    select: { id: true, name: true, avatarUrl: true },
    orderBy: { name: "asc" },
  });
});

// Makes the same change to several issues. Each issue is checked and saved on
// its own, so one that is refused doesn't hold back the others.
export const updateIssues = reportErrors(async function (issueIds: string[], change: BulkChange): Promise<BulkResult> {
  const user = await getCurrentUser();
  if (!user) throw new UserError("Not signed in");

  const ids = cleanIds(issueIds);
  const { status, priority, dueDate, milestoneId, progress, addAssigneeId, removeAssigneeId, addLabel, removeLabel } = change;
  if (priority !== undefined && !(PRIORITIES as readonly string[]).includes(priority)) throw new UserError("Pick a valid priority");
  if (status === "") throw new UserError("Pick a status");
  parseDueDate(dueDate);
  const labelToAdd = addLabel === undefined ? undefined : await cleanLabels([addLabel]);

  const result: BulkResult = { changed: [], unchanged: [], failed: [] };
  const chatNews: ChatNews[] = [];

  for (const id of ids) {
    try {
      const access = await getIssueEditAccess(id, user);
      if (!access.canEdit) throw new UserError(access.reason ?? "You can't edit this issue");

      const before = await prisma.issue.findUniqueOrThrow({ where: { id }, include: { assignees: true } });
      const input: IssueChanges = {};
      if (status !== undefined && status !== before.status) input.status = status;
      if (priority !== undefined && priority !== before.priority) input.priority = priority;
      if (dueDate !== undefined && dueDate !== toDay(before.dueDate)) input.dueDate = dueDate;
      if (milestoneId !== undefined && milestoneId !== before.milestoneId) input.milestoneId = milestoneId;
      if (progress !== undefined && progress !== before.progress) input.progress = progress;

      const assigned = before.assignees.map((a) => a.userId);
      const nextAssigned = assigned.filter((userId) => userId !== removeAssigneeId);
      if (addAssigneeId && !nextAssigned.includes(addAssigneeId)) nextAssigned.push(addAssigneeId);
      if (nextAssigned.join() !== assigned.join()) input.assigneeIds = nextAssigned;

      const labels = parseLabels(before.labels);
      const nextLabels = labels.filter((l) => !removeLabel || !sameName(l, removeLabel));
      if (labelToAdd && !nextLabels.some((l) => sameName(l, labelToAdd))) nextLabels.push(labelToAdd);
      if (nextLabels.join() !== labels.join()) input.labels = nextLabels;

      if (Object.keys(input).length === 0) {
        result.unchanged.push(id);
        continue;
      }
      await saveIssue(user, id, input, chatNews);
      result.changed.push(id);
    } catch (err) {
      if (!(err instanceof UserError)) console.error(`[bulk edit] ${id}:`, err);
      result.failed.push({ id, reason: err instanceof UserError ? err.message : "Something went wrong" });
    }
  }

  await sendBulkChat(user, chatNews, change);

  if (result.failed.length === ids.length) {
    throw new UserError([...new Set(result.failed.map((f) => f.reason))].join(" "));
  }
  return result;
});

const KIND_RANK: NotificationKind[] = ["assigned", "issue", "project"];

// One chat message for each project, however many of its issues changed.
async function sendBulkChat(user: NonNullable<CurrentUser>, news: ChatNews[], change: BulkChange) {
  if (news.length === 0) return;

  const people = await prisma.user.findMany({
    where: { id: { in: [change.addAssigneeId, change.removeAssigneeId].filter((id): id is string => !!id) } },
    select: { id: true, name: true },
  });
  const nameOf = (id: string) => people.find((p) => p.id === id)?.name ?? "Unknown";
  const milestone = change.milestoneId ? await prisma.milestone.findUnique({ where: { id: change.milestoneId }, select: { name: true } }) : null;
  const changes: { label: string; value: string }[] = [
    change.status !== undefined && { label: "Status", value: change.status },
    change.priority !== undefined && { label: "Priority", value: change.priority },
    change.dueDate !== undefined && { label: "Due date", value: change.dueDate ? formatDay(change.dueDate) : "Removed" },
    change.milestoneId !== undefined && { label: "Milestone", value: milestone?.name ?? "Removed" },
    !!change.addAssigneeId && { label: "Assigned", value: nameOf(change.addAssigneeId) },
    !!change.removeAssigneeId && { label: "Unassigned", value: nameOf(change.removeAssigneeId) },
    !!change.addLabel && { label: "Label added", value: change.addLabel },
    !!change.removeLabel && { label: "Label removed", value: change.removeLabel },
  ].flatMap((c) => c || []);

  const projects = await prisma.project.findMany({
    where: { id: { in: news.map((n) => n.projectId) } },
    select: { id: true, name: true },
  });
  for (const project of projects) {
    const ofProject = news.filter((n) => n.projectId === project.id);
    // Someone reached through several issues hears it for the reason that concerns them most.
    const recipients = new Map<string, ChatNews["recipients"][number]>();
    for (const r of ofProject.flatMap((n) => n.recipients)) {
      const known = recipients.get(r.user.id);
      if (!known || KIND_RANK.indexOf(r.kind) < KIND_RANK.indexOf(known.kind)) recipients.set(r.user.id, r);
    }
    await dispatchNotification(
      [...recipients.values()].map((r) => r.user),
      issuesUpdatedMessage({
        issueIds: ofProject.map((n) => n.issueId),
        projectName: project.name,
        changes,
        actorName: user.name,
        url: appUrl(`/projects/${project.id}`),
      }),
      {
        event: "issues_updated",
        projectId: project.id,
        actorId: user.id,
        // Only its kind is used, for the switches in people's settings.
        inbox: (userId) => ({ kind: recipients.get(userId)?.kind ?? "project", text: "updated", subject: project.name, href: null }),
      },
      { only: "chat" },
    );
  }
}

// Moves the issue to the trash, from where it can be restored for a while.
export const deleteIssue = reportErrors(async function (issueId: string) {
  await moveToTrash(issueId, await authorize({ action: "issue.delete", issueId }));
  revalidatePath("/", "layout");
});

type TimelinePerson = {
  id: string;
  name: string;
  avatarUrl: string | null;
};

export interface IssueTimeline {
  issue: {
    id: string;
    projectId: string;
    title: string;
    status: string;
    priority: string;
    createdAt: string;
    creator: TimelinePerson | null;
    assignees: TimelinePerson[];
  };

  events: {
    id: string;
    field: string;
    fromValue: string | null;
    toValue: string | null;
    createdAt: string;
    user: TimelinePerson | null;
  }[];

  // Names for ids referenced in event values
  // (assignees, milestones, cycles).
  names: Record<string, string>;

  // People referenced by assignee changes,
  // for avatars in the timeline.
  people: Record<string, TimelinePerson>;
}

// Full audit trail of one issue,
// oldest first, for the card's Timeline dialog.
export const getIssueTimeline = reportErrors(async function (
  issueId: string,
): Promise<IssueTimeline> {
  const user = await getCurrentUser();

  if (!user) {
    throw new UserError("Not signed in");
  }

  const personSelect = {
    select: {
      id: true,
      name: true,
      avatarUrl: true,
    },
  } as const;

  const issue = await prisma.issue.findUnique({
    where: {
      id: issueId,
    },

    select: {
      id: true,
      title: true,
      status: true,
      priority: true,
      createdAt: true,
      projectId: true,

      creator: personSelect,

      assignees: {
        select: {
          user: personSelect,
        },
      },

      activity: {
        orderBy: {
          createdAt: "asc",
        },

        include: {
          user: {
            select: {
              id: true,
              name: true,
              avatarUrl: true,
            },
          },
        },
      },
    },
  });

  if (!issue) {
    throw new UserError("Issue not found");
  }

  if (!(await isAllowed(user, { action: "project.read", projectId: issue.projectId }))) {
    throw new UserError("You don't have access to this issue");
  }

  const assigneeIds = new Set(
    issue.activity
      .filter((activity) => activity.field === "assignees")
      .flatMap((activity) => [activity.fromValue, activity.toValue])
      .flatMap((value) => (value ? value.split(",").filter(Boolean) : [])),
  );

  const [names, people] = await Promise.all([
    getActivityReferenceNames(issue.activity),

    assigneeIds.size
      ? prisma.user.findMany({
          where: {
            id: {
              in: [...assigneeIds],
            },
          },

          ...personSelect,
        })
      : Promise.resolve([] as TimelinePerson[]),
  ]);

  return {
    issue: {
      id: issue.id,

      projectId: issue.projectId,

      title: issue.title,

      status: issue.status,

      priority: issue.priority,

      createdAt: issue.createdAt.toISOString(),

      creator: issue.creator,

      assignees: issue.assignees.map((assignee) => assignee.user),
    },

    events: issue.activity.map((activity) => ({
      id: activity.id,

      field: activity.field,

      fromValue: activity.fromValue,

      toValue: activity.toValue,

      createdAt: activity.createdAt.toISOString(),

      user: activity.user,
    })),

    names,

    people: Object.fromEntries(people.map((person) => [person.id, person])),
  };
});
