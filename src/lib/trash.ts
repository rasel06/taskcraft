import type { Prisma } from "@prisma/client";
import { UserError } from "@/lib/action-result";
import { parseIssueAttachments } from "@/lib/attachments";
import { recordAudit } from "@/lib/audit";
import { blockerProblem, lockLinks, parentProblem } from "@/lib/issue-links";
import { isSqlite, prisma } from "@/lib/prisma";
import { deleteUpload } from "@/lib/private-uploads";
import { TRASH_DAYS } from "@/lib/trash-days";

// A deleted issue leaves the Issue table and is kept whole in TrashedIssue, so
// nothing that lists, counts or searches issues has to know about the trash.

const DAY_MS = 86_400_000;
const CHECK_EVERY_MS = 60 * 60_000;

interface Actor {
  id: string;
  name: string;
}

// Everything that is deleted along with an issue. Inbox entries aren't kept.
const WHOLE_ISSUE = {
  assignees: true,
  activity: true,
  lastViews: true,
  comments: { include: { attachments: true } },
  subtasks: { select: { id: true } },
  blockedBy: true,
  blocking: true,
} satisfies Prisma.IssueInclude;

// Dates are text once stored as JSON; Prisma takes them back that way.
type Stored<T> = { [K in keyof T]: T[K] extends Date ? string : T[K] extends Date | null ? string | null : T[K] extends (infer R)[] ? Stored<R>[] : T[K] };
type StoredIssue = Stored<Prisma.IssueGetPayload<{ include: typeof WHOLE_ISSUE }>>;

// Files are listed with a line for each, so one can be looked up.
const parseFiles = (files: string) => files.split("\n").filter(Boolean);

export async function moveToTrash(issueId: string, actor: Actor) {
  await prisma.$transaction(async (tx) => {
    await lockLinks(tx);
    // Keeps comments and changes from slipping in between reading and deleting.
    if (!isSqlite) await tx.$queryRaw`SELECT id FROM "Issue" WHERE id = ${issueId} FOR UPDATE`;
    const issue = await tx.issue.findUnique({ where: { id: issueId }, include: WHOLE_ISSUE });
    if (!issue) throw new UserError("Issue not found");

    const files = [...parseIssueAttachments(issue.attachments), ...issue.comments.flatMap((c) => c.attachments)].map((a) => a.url);
    await tx.issue.delete({ where: { id: issueId } });
    await tx.trashedIssue.create({
      data: {
        id: issue.id,
        title: issue.title,
        projectId: issue.projectId,
        deletedById: actor.id,
        deletedByName: actor.name,
        files: files.join("\n"),
        data: JSON.parse(JSON.stringify(issue)),
      },
    });
    await recordAudit({ action: "issue.deleted", actor, target: { id: issue.id, name: `${issue.id} ${issue.title}` } }, tx);
  });
}

// Puts an issue back. Whatever it referred to that is gone by now is left out;
// `notes` says what that means for the issue.
export async function restoreFromTrash(issueId: string, actor: Actor): Promise<{ projectId: string; notes: string[] }> {
  return prisma.$transaction(async (tx) => {
    await lockLinks(tx);
    const trashed = await tx.trashedIssue.findUnique({ where: { id: issueId } });
    // Of two people restoring or deleting it at once, only one gets past this.
    const claimed = await tx.trashedIssue.deleteMany({ where: { id: issueId } });
    if (!trashed || claimed.count === 0) throw new UserError("This issue isn't in the trash any more");

    // Issues deleted before there were subtasks and blockers don't have those.
    const { assignees, activity, comments, lastViews, subtasks = [], blockedBy = [], blocking = [], ...issue } =
      trashed.data as unknown as StoredIssue;
    const project = await tx.project.findUniqueOrThrow({
      where: { id: issue.projectId },
      select: { teamId: true, issueStatuses: { orderBy: { position: "asc" }, select: { name: true, isDefault: true } } },
    });
    const userIds = [issue.creatorId, ...[...assignees, ...activity, ...comments, ...lastViews].map((row) => row.userId)];
    const [users, milestone, cycle] = await Promise.all([
      tx.user.findMany({ where: { id: { in: [...new Set(userIds)].filter((id): id is string => !!id) } }, select: { id: true } }),
      issue.milestoneId ? tx.milestone.count({ where: { id: issue.milestoneId, projectId: issue.projectId } }) : 1,
      issue.cycleId ? tx.cycle.count({ where: { id: issue.cycleId, teamId: project.teamId } }) : 1,
    ]);
    const known = new Set(users.map((u) => u.id));
    const stillKnown = (id: string | null) => (id && known.has(id) ? id : null);

    const notes: string[] = [];
    const { issueStatuses: statuses } = project;
    let status = issue.status;
    if (statuses.length > 0 && !statuses.some((s) => s.name === status)) {
      status = (statuses.find((s) => s.isDefault) ?? statuses[0]).name;
      notes.push(`Its status "${issue.status}" is gone, so it's now "${status}".`);
    }
    if (!milestone) notes.push("Its milestone was deleted.");
    if (!cycle) notes.push("Its cycle was deleted.");
    const parentId = issue.parentId && !(await parentProblem(tx, { projectId: issue.projectId }, issue.parentId)) ? issue.parentId : null;
    if (issue.parentId && !parentId) notes.push(`It's no longer a subtask of ${issue.parentId}.`);

    await tx.issue.create({
      data: {
        ...issue,
        status,
        creatorId: stillKnown(issue.creatorId),
        milestoneId: milestone ? issue.milestoneId : null,
        cycleId: cycle ? issue.cycleId : null,
        parentId,
      },
    });
    // Its links to issues that still exist, unless those have changed too much.
    for (const { id } of subtasks) {
      const subtask = await tx.issue.findUnique({ where: { id }, select: { id: true, projectId: true, parentId: true, updatedAt: true } });
      if (!subtask || subtask.parentId || (await parentProblem(tx, subtask, issueId))) continue;
      await tx.issue.update({ where: { id }, data: { parentId: issueId, updatedAt: subtask.updatedAt } });
    }
    for (const { blockedId, blockerId } of [...blockedBy, ...blocking]) {
      const other = blockedId === issueId ? blockerId : blockedId;
      if ((await tx.issue.count({ where: { id: other } })) === 0 || (await blockerProblem(tx, blockedId, blockerId))) continue;
      await tx.issueBlock.create({ data: { blockedId, blockerId } });
    }
    await tx.issueAssignee.createMany({ data: assignees.filter((a) => known.has(a.userId)) });
    await tx.issueLastView.createMany({ data: lastViews.filter((v) => known.has(v.userId)) });
    await tx.issueActivity.createMany({ data: activity.map((a) => ({ ...a, userId: stillKnown(a.userId) })) });

    // Replies refer to the comment they answer, so those come first.
    const rows = comments.map((c) => ({
      id: c.id, issueId, userId: stillKnown(c.userId), parentId: c.parentId, body: c.body, createdAt: c.createdAt, updatedAt: c.updatedAt,
    }));
    await tx.issueComment.createMany({ data: rows.filter((c) => !c.parentId) });
    await tx.issueComment.createMany({ data: rows.filter((c) => c.parentId) });
    await tx.issueCommentAttachment.createMany({ data: comments.flatMap((c) => c.attachments) });

    await tx.issueActivity.create({ data: { issueId, field: "restored", userId: actor.id } });
    if (status !== issue.status) {
      await tx.issueActivity.create({ data: { issueId, field: "status", fromValue: issue.status, toValue: status, userId: actor.id } });
    }
    await recordAudit({ action: "issue.restored", actor, target: { id: issueId, name: `${issueId} ${issue.title}` } }, tx);
    return { projectId: issue.projectId, notes };
  });
}

// Deletes one issue from the trash for good, with its files.
export async function deleteForGood(issueId: string, actor: Actor) {
  const files = await prisma.$transaction(async (tx) => {
    const trashed = await tx.trashedIssue.findUnique({ where: { id: issueId }, select: { title: true, files: true } });
    const claimed = await tx.trashedIssue.deleteMany({ where: { id: issueId } });
    if (!trashed || claimed.count === 0) throw new UserError("This issue isn't in the trash any more");
    await recordAudit({ action: "issue.purged", actor, target: { id: issueId, name: `${issueId} ${trashed.title}` } }, tx);
    return parseFiles(trashed.files);
  });
  await Promise.all(files.map((file) => deleteUpload(file)));
}

export async function trashedFiles(projectId: string): Promise<string[]> {
  const rows = await prisma.trashedIssue.findMany({ where: { projectId }, select: { files: true } });
  return rows.flatMap((row) => parseFiles(row.files));
}

// Empties the trash of what has been in it for too long. Safe to run on several
// servers at once. Returns how many issues were deleted.
export async function emptyOldTrash(now = new Date()): Promise<number> {
  const tooOld = { deletedAt: { lt: new Date(now.getTime() - TRASH_DAYS * DAY_MS) } };
  let deleted = 0;
  for (const { id, files } of await prisma.trashedIssue.findMany({ where: tooOld, select: { id: true, files: true } })) {
    // Skipped when it was restored, or restored and deleted again, in the meantime.
    const { count } = await prisma.trashedIssue.deleteMany({ where: { id, ...tooOld } });
    if (count === 0) continue;
    deleted++;
    await Promise.all(parseFiles(files).map((file) => deleteUpload(file)));
  }
  return deleted;
}

export function startTrashCleanup() {
  async function check() {
    try {
      const deleted = await emptyOldTrash();
      if (deleted > 0) console.log(`[trash] deleted ${deleted} old issue${deleted === 1 ? "" : "s"} for good`);
    } catch (err) {
      console.error("[trash] cleanup failed:", err);
    }
    setTimeout(check, CHECK_EVERY_MS).unref();
  }
  setTimeout(check, 60_000).unref();
}
