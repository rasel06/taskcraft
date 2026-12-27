import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { getIssueLinks, getProjectIssues } from "@/lib/data";
import { ADMIN_GRANTS, MEMBER_GRANTS, serializeGrants, type Grants } from "@/lib/grants";
import { prisma } from "@/lib/prisma";
import * as issuesActions from "@/actions/issues";
import * as trashActions from "@/actions/trash";
import { unwrap } from "./unwrap";

const issues = unwrap(issuesActions);
const trash = unwrap(trashActions);
const run = randomUUID().slice(0, 8);
// Clean up by name, never by an id: Prisma reads a missing id as "every row".
const ours = { name: { endsWith: run } };
// Boss may do everything. Ann is a plain member of the first team only.
type Name = "boss" | "ann";
const users = {} as Record<Name, NonNullable<Parameters<typeof getIssueLinks>[1]>>;
let project = "";
let other = "";

const signIn = (name: Name) => Object.assign(globalThis, { testSession: `${name}-${run}` });
const create = async (title: string, more: object = {}) =>
  (await issues.createIssue({ projectId: project, title, priority: "High", status: "", ...more } as never)).id;
const view = async (id: string, projectId = project) => (await getProjectIssues(projectId, users.boss)).find((i) => i.id === id)!;
const history = async (id: string) =>
  (await prisma.issueActivity.findMany({ where: { issueId: id, field: { not: "created" } }, orderBy: { createdAt: "asc" } })).map((a) => [a.field, a.fromValue, a.toValue]);
const ids = (links: { id: string }[]) => links.map((l) => l.id);

async function person(name: Name, grants: Grants) {
  const role = await prisma.workspaceRole.create({ data: { name: `${name}-${run}`, permissions: serializeGrants(grants) } });
  const user = await prisma.user.create({ data: { name: `${name}-${run}`, email: `${name}-${run}@links.invalid`, passwordHash: "x", roleId: role.id } });
  await prisma.session.create({ data: { id: `${name}-${run}`, userId: user.id, expiresAt: new Date(Date.now() + 600_000) } });
  users[name] = { id: user.id, role: { permissions: role.permissions } };
}

async function newProject(letter: string, members: Name[]) {
  const team = await prisma.team.create({
    data: { name: `${letter}-${run}`, identifier: `${letter}${run}`.toUpperCase(), members: { create: members.map((m) => ({ userId: users[m].id })) } },
  });
  return (await prisma.project.create({
    data: {
      name: `${letter}-${run}`, teamId: team.id, leadId: users.boss.id, creatorId: users.boss.id,
      issueStatuses: { create: [{ name: "Todo", isDefault: true, position: 0, category: "planned" }, { name: "Done", position: 1, category: "completed" }] },
    },
  })).id;
}

before(async () => {
  await person("boss", ADMIN_GRANTS);
  await person("ann", MEMBER_GRANTS);
  project = await newProject("L", ["boss", "ann"]);
  other = await newProject("M", ["boss"]);
});

beforeEach(() => signIn("boss"));

after(async () => {
  await prisma.project.deleteMany({ where: ours });
  await prisma.team.deleteMany({ where: ours });
  await prisma.user.deleteMany({ where: ours });
  await prisma.workspaceRole.deleteMany({ where: ours });
  await prisma.$disconnect();
});

test("subtasks count towards their parent, and both histories tell", async () => {
  const parent = await create("parent");
  assert.equal((await view(parent)).subtasks, null);
  const a = await create("a", { parentId: parent });
  const b = await create("b");
  await issues.updateIssue(b, { parentId: parent });
  await issues.updateIssue(a, { status: "Done" });
  assert.deepEqual((await view(parent)).subtasks, { done: 1, total: 2 });
  assert.equal((await view(a)).parentId, parent);

  const links = await getIssueLinks(parent, users.boss);
  assert.deepEqual(links.subtasks.map((s) => [s.id, s.title, s.closed]), [[a, "a", true], [b, "b", false]]);
  assert.equal((await getIssueLinks(b, users.boss)).parent?.id, parent);

  await issues.updateIssue(b, { parentId: null });
  assert.deepEqual((await view(parent)).subtasks, { done: 1, total: 1 });
  assert.deepEqual(await history(b), [["parentId", null, parent], ["parentId", parent, null]]);
  assert.deepEqual(await history(parent), [["subtask_added", null, a], ["subtask_added", null, b], ["subtask_removed", null, b]]);
});

test("subtasks go one level deep and stay in the project", async () => {
  const parent = await create("parent");
  const child = await create("child", { parentId: parent });
  const loose = await create("loose");
  const foreign = await create("foreign", { projectId: other });
  await assert.rejects(create("x", { parentId: child }), /is a subtask itself/);
  await assert.rejects(issues.updateIssue(loose, { parentId: child }), /is a subtask itself/);
  await assert.rejects(issues.updateIssue(parent, { parentId: loose }), /has subtasks/);
  await assert.rejects(issues.updateIssue(loose, { parentId: loose }), /its own subtask/);
  await assert.rejects(issues.updateIssue(loose, { parentId: foreign }), /same project/);
  await assert.rejects(create("x", { parentId: foreign }), /same project/);
  await assert.rejects(create("x", { parentId: "NOPE-1" }), /same project/);
  // Saving the parent it already has is no change.
  await issues.updateIssue(child, { parentId: parent });
  assert.deepEqual(await history(child), []);
});

test("an issue is blocked while something it waits for is open", async () => {
  const issue = await create("issue");
  const first = await create("first");
  const second = await create("second", { projectId: other });
  await issues.updateIssue(issue, { addBlockerId: first });
  await issues.updateIssue(issue, { addBlockerId: second });
  await issues.updateIssue(issue, { addBlockerId: second });
  assert.deepEqual((await view(issue)).blockedBy, [first, second].sort());
  assert.deepEqual(ids((await getIssueLinks(second, users.boss)).blocking), [issue]);
  await issues.updateIssue(first, { status: "Done" });
  assert.deepEqual((await view(issue)).blockedBy, [second]);
  await issues.updateIssue(issue, { status: "Done" });
  assert.deepEqual((await view(issue)).blockedBy, []);
  await issues.updateIssue(issue, { status: "Todo" });
  await issues.updateIssue(issue, { removeBlockerId: second });
  assert.deepEqual((await view(issue)).blockedBy, []);
  assert.deepEqual((await history(issue)).filter(([field]) => field === "blockedBy"), [
    ["blockedBy", null, first], ["blockedBy", first, [first, second].sort().join()], ["blockedBy", [first, second].sort().join(), first],
  ]);
});

test("issues can't wait for each other in a circle, not even at the same moment", async () => {
  const [a, b, c] = [await create("a"), await create("b"), await create("c")];
  await assert.rejects(issues.updateIssue(a, { addBlockerId: a }), /blocked by itself/);
  await issues.updateIssue(a, { addBlockerId: b });
  await issues.updateIssue(b, { addBlockerId: c });
  await assert.rejects(issues.updateIssue(b, { addBlockerId: a }), /already waiting/);
  await assert.rejects(issues.updateIssue(c, { addBlockerId: a }), /already waiting/);

  const [x, y] = [await create("x"), await create("y")];
  const results = await Promise.allSettled([issues.updateIssue(x, { addBlockerId: y }), issues.updateIssue(y, { addBlockerId: x })]);
  assert.deepEqual(results.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
  // Two different blockers added together are both kept.
  await Promise.all([issues.updateIssue(c, { addBlockerId: x }), issues.updateIssue(c, { addBlockerId: y })]);
  assert.equal((await view(c)).blockedBy.length, 2);
});

test("links follow permissions and don't give away other projects", async () => {
  const mine = await create("mine");
  const secret = await create("secret plan", { projectId: other });
  await issues.updateIssue(mine, { addBlockerId: secret });
  const [blocker] = (await getIssueLinks(mine, users.ann)).blockedBy;
  assert.deepEqual([blocker.id, blocker.title, blocker.status, blocker.assignees], [secret, null, null, []]);

  signIn("ann");
  await assert.rejects(issues.updateIssue(mine, { removeBlockerId: secret }), /edit|permission/i);
  await assert.rejects(issues.updateIssue(mine, { parentId: null }), /edit|permission/i);
  const own = await create("own", { parentId: mine });
  await assert.rejects(issues.updateIssue(own, { addBlockerId: secret }), /Issue not found/);
  await assert.rejects(issues.updateIssue(own, { addBlockerId: "NOPE-1" }), /Issue not found/);
  await issues.updateIssue(own, { addBlockerId: mine });
  assert.deepEqual((await view(own)).blockedBy, [mine]);
});

test("links survive the trash", async () => {
  const [parent, before, after] = [await create("parent"), await create("before"), await create("after")];
  const child = await create("child", { parentId: parent });
  await issues.updateIssue(parent, { addBlockerId: before });
  await issues.updateIssue(after, { addBlockerId: parent });
  const { updatedAt } = await prisma.issue.findUniqueOrThrow({ where: { id: child } });

  await issues.deleteIssue(parent);
  assert.equal((await view(child)).parentId, null);
  assert.deepEqual((await view(after)).blockedBy, []);
  assert.deepEqual((await trash.restoreIssue(parent)).notes, []);
  const links = await getIssueLinks(parent, users.boss);
  assert.deepEqual([ids(links.subtasks), ids(links.blockedBy), ids(links.blocking)], [[child], [before], [after]]);
  assert.deepEqual((await prisma.issue.findUniqueOrThrow({ where: { id: child } })).updatedAt, updatedAt);

  // Both gone: the subtask comes back first, without its parent.
  await issues.deleteIssue(child);
  await issues.deleteIssue(parent);
  // Meanwhile "before" waits for "after", so putting both links back would close a circle.
  await issues.updateIssue(before, { addBlockerId: after });
  assert.deepEqual((await trash.restoreIssue(child)).notes, [`It's no longer a subtask of ${parent}.`]);
  await trash.restoreIssue(parent);
  const back = await getIssueLinks(parent, users.boss);
  assert.equal(back.blockedBy.length + back.blocking.length, 1);
});

test("issues that were in the trash before links existed can still be restored", async () => {
  const id = await create("old");
  await issues.deleteIssue(id);
  const { data } = await prisma.trashedIssue.findUniqueOrThrow({ where: { id } });
  const old = { ...(data as Record<string, unknown>) };
  for (const key of ["parentId", "subtasks", "blockedBy", "blocking"]) delete old[key];
  await prisma.trashedIssue.update({ where: { id }, data: { data: old as never } });
  assert.deepEqual((await trash.restoreIssue(id)).notes, []);
  assert.equal((await view(id)).parentId, null);
});
