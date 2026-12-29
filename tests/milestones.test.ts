import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { getProjectIssues, getProjectSetups, getVisibleTeams } from "@/lib/data";
import { MANAGER_GRANTS, serializeGrants } from "@/lib/grants";
import { prisma } from "@/lib/prisma";
import { issueStanding, percentDone, progressOf, statusLookup } from "@/lib/project-status";
import * as issuesActions from "@/actions/issues";
import * as milestonesActions from "@/actions/milestones";
import { unwrap } from "./unwrap";

const issues = unwrap(issuesActions);
const milestones = unwrap(milestonesActions);
const run = randomUUID().slice(0, 8);
const ours = { name: { endsWith: run } };
const ids = { ann: "", bob: "" };
const projects = { one: "", two: "" };
const marks = { alpha: "", beta: "", foreign: "" };

const ann = () => prisma.user.findUniqueOrThrow({ where: { id: ids.ann }, include: { role: true } }) as never;
const create = async (more: object = {}, projectId = projects.one) => (await issues.createIssue({ projectId, title: "Work", priority: "Medium", status: "", ...more } as never)).id;
const milestoneOf = async (id: string) => (await prisma.issue.findUniqueOrThrow({ where: { id } })).milestoneId;

before(async () => {
  const role = await prisma.workspaceRole.create({ data: { name: `manager-${run}`, permissions: serializeGrants(MANAGER_GRANTS) } });
  for (const name of ["ann", "bob"] as const) {
    ids[name] = (await prisma.user.create({ data: { name: `${name}-${run}`, email: `${name}-${run}@miles.invalid`, passwordHash: "x", roleId: role.id } })).id;
  }
  await prisma.session.create({ data: { id: `ann-${run}`, userId: ids.ann, expiresAt: new Date(Date.now() + 600_000) } });
  Object.assign(globalThis, { testSession: `ann-${run}` });
  const team = await prisma.team.create({
    data: { name: `miles-${run}`, identifier: `M${run}`.toUpperCase(), members: { create: [{ userId: ids.ann }, { userId: ids.bob }] } },
  });
  for (const key of ["one", "two"] as const) {
    projects[key] = (await prisma.project.create({
      data: {
        name: `${key}-${run}`, teamId: team.id, leadId: ids.bob, creatorId: ids.ann, members: { create: { userId: ids.bob } },
        issueStatuses: { create: [{ name: "Todo", isDefault: true, position: 0 }, { name: "Doing", position: 1, category: "started" }, { name: "Done", position: 2, category: "completed" }] },
      },
    })).id;
  }
  marks.alpha = (await milestones.addMilestone(projects.one, { name: "Alpha" })).id;
  marks.beta = (await milestones.addMilestone(projects.one, { name: "Beta" })).id;
  marks.foreign = (await milestones.addMilestone(projects.two, { name: "Foreign" })).id;
});

after(async () => {
  const made = await prisma.project.findMany({ where: ours, select: { id: true } });
  await prisma.notificationLog.deleteMany({ where: { projectId: { in: made.map((p) => p.id) } } });
  await prisma.auditEvent.deleteMany({ where: { actorName: { endsWith: run } } });
  await prisma.team.deleteMany({ where: ours });
  await prisma.user.deleteMany({ where: ours });
  await prisma.workspaceRole.deleteMany({ where: ours });
  await prisma.$disconnect();
});

test("an issue can be put in a milestone, moved and taken out", async () => {
  const id = await create({ milestoneId: marks.alpha });
  const listed = (await getProjectIssues(projects.one, await ann())).find((i) => i.id === id)!;
  assert.deepEqual([listed.milestoneId, listed.milestoneName], [marks.alpha, "Alpha"]);

  await issues.updateIssue(id, { milestoneId: marks.beta });
  const told = await prisma.notification.findFirstOrThrow({ where: { userId: ids.bob, issueId: id, text: "updated" } });
  assert.equal(told.body, "Milestone: Alpha → Beta", "people read names, not ids");

  await issues.updateIssue(id, { milestoneId: null });
  assert.equal(await milestoneOf(id), null);
  assert.equal(await prisma.issueActivity.count({ where: { issueId: id, field: "milestoneId" } }), 2);
});

test("the New issue dialog gets each project's milestones, oldest first", async () => {
  const team = (await getVisibleTeams(await ann())).find((t) => t.name === `miles-${run}`)!;
  assert.deepEqual(team.projects.find((p) => p.id === projects.one)!.milestones.map((m) => m.name), ["Alpha", "Beta"]);
});

test("several issues can be put in a milestone at once, but not in another project's", async () => {
  const [a, b, elsewhere] = [await create(), await create({ milestoneId: marks.beta }), await create({}, projects.two)];
  const result = await issues.updateIssues([a, b, elsewhere], { milestoneId: marks.beta });
  assert.deepEqual([result.changed, result.unchanged, result.failed.map((f) => f.id)], [[a], [b], [elsewhere]]);
  assert.match(result.failed[0].reason, /another project/);
  await issues.updateIssues([a, b], { milestoneId: null });
  assert.deepEqual([await milestoneOf(a), await milestoneOf(b)], [null, null]);
});

test("deleting a milestone keeps its issues", async () => {
  const { id: gone } = await milestones.addMilestone(projects.one, { name: "Gone" });
  const id = await create({ milestoneId: gone });
  const setup = (await getProjectSetups(await ann(), [projects.one]))[projects.one];
  assert.deepEqual(setup.milestones.filter((m) => m.id === gone).map((m) => m.issues), [1]);
  await milestones.deleteMilestone(gone);
  assert.equal(await milestoneOf(id), null);
});

test("a milestone's progress counts like a project's", () => {
  const status = (name: string, category: string, position: number) => ({ id: name, name, color: "", category, position, isDefault: false, progress: null }) as never;
  const workflow = [status("Todo", "planned", 0), status("Doing", "started", 1), status("Done", "completed", 2)];
  const progress = progressOf(["Todo", "Doing", "Done", "Done", "Unknown"].map((s) => issueStanding({ status: s, progress: null }, statusLookup(workflow))));
  assert.deepEqual(progress, { total: 5, done: 2, started: 1, partial: 0.5, cancelled: 0 });
  assert.equal(percentDone(progress), 50);
  assert.deepEqual(progressOf([]), { total: 0, done: 0, started: 0, partial: 0, cancelled: 0 });
});
