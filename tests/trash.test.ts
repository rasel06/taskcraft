import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { Prisma } from "@prisma/client";
import { getProjectIssues } from "@/lib/data";
import { serializeGrants, type Grants } from "@/lib/grants";
import { trashWhere } from "@/lib/policy";
import { prisma } from "@/lib/prisma";
import { emptyOldTrash } from "@/lib/trash";
import { TRASH_DAYS } from "@/lib/trash-days";
import * as commentsActions from "@/actions/comments";
import * as issuesActions from "@/actions/issues";
import * as trashActions from "@/actions/trash";
import { unwrap } from "./unwrap";

const comments = unwrap(commentsActions);
const issues = unwrap(issuesActions);
const trash = unwrap(trashActions);
const run = randomUUID().slice(0, 8);
// Clean up by name, never by an id: Prisma reads a missing id as "every row".
const ours = { name: { endsWith: run } };
// Boss may delete everything in the team, Own only what is theirs, Guest is about to be deleted.
const people = ["boss", "own", "guest"] as const;
type Name = (typeof people)[number];
const ids = {} as Record<Name, string>;
let team = "";
let project = "";

const signIn = (name: Name) => Object.assign(globalThis, { testSession: `${name}-${run}` });
const whole = (id: string) =>
  prisma.issue.findUnique({
    where: { id },
    include: {
      assignees: { orderBy: { id: "asc" } }, activity: { orderBy: { id: "asc" } }, lastViews: { orderBy: { id: "asc" } },
      comments: { orderBy: { id: "asc" }, include: { attachments: true } },
    },
  });
const create = async (more: object = {}) =>
  (await issues.createIssue({ projectId: project, title: "Bin “me” বাংলা", priority: "High", status: "Doing", ...more } as never)).id;

async function person(name: Name, grants: Grants) {
  const role = await prisma.workspaceRole.create({ data: { name: `${name}-${run}`, permissions: serializeGrants(grants) } });
  ids[name] = (await prisma.user.create({ data: { name: `${name}-${run}`, email: `${name}-${run}@trash.invalid`, passwordHash: "x", roleId: role.id } })).id;
  await prisma.session.create({ data: { id: `${name}-${run}`, userId: ids[name], expiresAt: new Date(Date.now() + 600_000) } });
}

before(async () => {
  const base: Grants = { "project.read": "member", "issue.create": "member", "comment.create": "member" };
  await person("boss", { ...base, "issue.update": "member", "issue.delete": "member" });
  await person("own", { ...base, "issue.update": "own", "issue.delete": "own" });
  await person("guest", base);
  team = (await prisma.team.create({ data: { name: `trash-${run}`, identifier: `T${run}`.toUpperCase(), members: { create: people.map((p) => ({ userId: ids[p] })) } } })).id;
});

beforeEach(async () => {
  signIn("boss");
  project = (await prisma.project.create({
    data: {
      name: `${randomUUID()}-${run}`, teamId: team, leadId: ids.boss, creatorId: ids.boss,
      issueStatuses: { create: [{ name: "Todo", isDefault: true, position: 0 }, { name: "Doing", position: 1 }] },
    },
  })).id;
});

after(async () => {
  await prisma.auditEvent.deleteMany({ where: { actorName: { endsWith: run } } });
  await prisma.team.deleteMany({ where: ours });
  await prisma.user.deleteMany({ where: ours });
  await prisma.workspaceRole.deleteMany({ where: ours });
  await prisma.$disconnect();
});

test("everything about an issue comes back as it was", async () => {
  const milestone = await prisma.milestone.create({ data: { projectId: project, name: "M" } });
  const cycle = await prisma.cycle.create({ data: { teamId: team, number: 1, startDate: new Date(0), targetDate: new Date(1) } });
  const id = await create({ description: "Text", labels: ["a", "b"], dueDate: "2031-02-03", assigneeIds: [ids.own, ids.guest], milestoneId: milestone.id, cycleId: cycle.id });
  const top = await comments.addComment(id, "First");
  signIn("own");
  await comments.addComment(id, "Reply", top.id);
  await prisma.issueCommentAttachment.create({ data: { commentId: top.id, fileName: "a.pdf", fileType: "application/pdf", fileSize: 1, url: `comments/${randomUUID()}.pdf` } });
  // An old issue must not look new or recently changed after a restore.
  await prisma.issue.update({ where: { id }, data: { createdAt: new Date("2025-01-02T03:04:05.678Z"), updatedAt: new Date("2025-02-03T04:05:06.789Z") } });
  signIn("boss");
  const before = (await whole(id))!;
  assert.ok(before.assignees.length === 2 && before.comments.length === 2 && before.lastViews.length > 0 && before.activity.length > 2);

  await issues.deleteIssue(id);
  assert.equal(await whole(id), null);
  assert.deepEqual(await getProjectIssues(project, { id: ids.boss } as never), []);
  assert.equal(await prisma.issueComment.count({ where: { issueId: id } }), 0);

  assert.deepEqual(await trash.restoreIssue(id), { projectId: project, notes: [] });
  const { activity, ...rest } = (await whole(id))!;
  const { activity: oldActivity, ...oldRest } = before;
  assert.deepEqual(rest, oldRest);
  assert.deepEqual(activity.filter((a) => a.field !== "restored"), oldActivity);
  assert.deepEqual(activity.filter((a) => a.field === "restored").map((a) => a.userId), [ids.boss]);
  assert.equal(await prisma.trashedIssue.count({ where: { id } }), 0);

  // The id isn't used again, and the same issue can go through it twice.
  await issues.deleteIssue(id);
  assert.notEqual(await create(), id);
  await trash.restoreIssue(id);
  const log = await prisma.auditEvent.findMany({ where: { targetId: id }, orderBy: { createdAt: "asc" } });
  assert.deepEqual(log.map((e) => e.action), ["issue.deleted", "issue.restored", "issue.deleted", "issue.restored"]);
});

test("what is gone in the meantime is left out", async () => {
  const milestone = await prisma.milestone.create({ data: { projectId: project, name: "M" } });
  const cycle = await prisma.cycle.create({ data: { teamId: team, number: 2, startDate: new Date(0), targetDate: new Date(1) } });
  signIn("guest");
  const id = await create({ assigneeIds: [ids.guest, ids.own], milestoneId: milestone.id, cycleId: cycle.id });
  const top = await comments.addComment(id, "By guest");
  signIn("boss");
  await comments.addComment(id, "Answer", top.id);
  await issues.deleteIssue(id);

  await prisma.user.delete({ where: { id: ids.guest } });
  await prisma.milestone.delete({ where: { id: milestone.id } });
  await prisma.cycle.delete({ where: { id: cycle.id } });
  await prisma.issueStatus.deleteMany({ where: { projectId: project, name: "Doing" } });

  const { notes } = await trash.restoreIssue(id);
  assert.equal(notes.length, 3);
  assert.match(notes[0], /"Doing" is gone, so it's now "Todo"/);
  const issue = (await whole(id))!;
  assert.deepEqual([issue.status, issue.creatorId, issue.milestoneId, issue.cycleId], ["Todo", null, null, null]);
  assert.deepEqual(issue.assignees.map((a) => a.userId), [ids.own]);
  assert.deepEqual(issue.comments.map((c) => [c.body, c.userId]).sort(), [["Answer", ids.boss], ["By guest", null]]);
  assert.ok(issue.activity.some((a) => a.field === "status" && a.fromValue === "Doing" && a.toValue === "Todo"));
});

test("people see and restore only what they may delete", async () => {
  const theirs = await create();
  await issues.deleteIssue(theirs);
  signIn("own");
  const mine = await create();
  await issues.deleteIssue(mine);
  const listed = async (name: Name) => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: ids[name] }, include: { role: true } });
    return (await prisma.trashedIssue.findMany({ where: { projectId: project, AND: trashWhere(user) } })).map((i) => i.id).sort();
  };
  assert.deepEqual(await listed("own"), [mine]);
  assert.deepEqual(await listed("boss"), [theirs, mine].sort());
  await assert.rejects(trash.restoreIssue(theirs), /don't have permission/);
  await assert.rejects(trash.purgeIssue(theirs), /don't have permission/);
  await trash.restoreIssue(mine);

  // No longer in the team: not even what they deleted themselves.
  await issues.deleteIssue(mine);
  await prisma.teamMember.deleteMany({ where: { teamId: team, userId: ids.own } });
  assert.deepEqual(await listed("own"), []);
  await assert.rejects(trash.restoreIssue(mine), /don't have permission/);
  await prisma.teamMember.create({ data: { teamId: team, userId: ids.own } });
});

test("of several people restoring at once, one succeeds and nothing is doubled", async () => {
  const id = await create();
  await comments.addComment(id, "Once");
  await issues.deleteIssue(id);
  const results = await Promise.allSettled([trash.restoreIssue(id), trash.restoreIssue(id), trash.restoreIssue(id)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await whole(id))!.comments.length, 1);
});

test("the trash is emptied after its time, not before", async () => {
  const [old, recent] = [await create(), await create()];
  await issues.deleteIssue(old);
  await issues.deleteIssue(recent);
  const now = new Date();
  const age = (id: string, days: number, ms = 0) =>
    prisma.trashedIssue.update({ where: { id }, data: { deletedAt: new Date(now.getTime() - days * 86_400_000 + ms) } });
  await age(old, TRASH_DAYS, -1000);
  await age(recent, TRASH_DAYS, 1000);
  assert.ok((await emptyOldTrash(now)) >= 1);
  assert.deepEqual((await prisma.trashedIssue.findMany({ where: { projectId: project } })).map((i) => i.id), [recent]);
  await assert.rejects(trash.restoreIssue(old), /isn't in the trash/);
});

test("the trash knows every relation of an issue", () => {
  const relations = (name: string) =>
    Prisma.dmmf.datamodel.models.find((m) => m.name === name)!.fields.filter((f) => f.kind === "object").map((f) => f.name).sort();
  const update = "teach src/lib/trash.ts about the new relation, then list it here";
  assert.deepEqual(relations("Issue"), ["activity", "assignees", "blockedBy", "blocking", "comments", "creator", "cycle", "lastViews", "milestone", "notifications", "parent", "project", "subtasks"], update);
  assert.deepEqual(relations("IssueComment"), ["attachments", "issue", "notifications", "parent", "replies", "user"], update);
});
