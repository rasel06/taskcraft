import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { getDashboard, getIssueScope, WEEKS } from "@/lib/dashboard";
import { getProjectsStatusReport } from "@/lib/data";
import { addDays, fromDay, today } from "@/lib/due-dates";
import { MEMBER_GRANTS, serializeGrants } from "@/lib/grants";
import { prisma } from "@/lib/prisma";
import { DEFAULT_PROJECT_STATUSES, issueShares, percentOf } from "@/lib/project-status";

const run = randomUUID().slice(0, 8);
// Clean up by name, never by an id: Prisma reads a missing id as "every row".
const ours = { name: { endsWith: run } };
const permissions = serializeGrants(MEMBER_GRANTS);
const ids = { ann: "", bob: "" };
const teams = { mine: "", other: "" };
let number = 0;

const dashboard = (name: keyof typeof ids) => getDashboard({ id: ids[name], role: { permissions } });

async function project(name: string, more: object = {}) {
  return (await prisma.project.create({
    data: {
      name: `${name}-${run}`, teamId: teams.mine, leadId: ids.bob, creatorId: ids.bob, status: "Backlog",
      issueStatuses: { create: [{ name: "Todo", isDefault: true, position: 0, category: "planned" }, { name: "Shipped", position: 1, category: "completed" }] },
      ...more,
    },
  })).id;
}

async function issue(projectId: string, days: number | null, { status = "Todo", to = "ann" as keyof typeof ids, blockers = [] as string[] } = {}) {
  number += 1;
  return (await prisma.issue.create({
    data: {
      id: `D${run}-${number}`, number, title: "x", status, projectId, dueDate: days === null ? null : fromDay(addDays(today(), days)),
      assignees: { create: { userId: ids[to] } }, blockedBy: { create: blockers.map((blockerId) => ({ blockerId })) },
    },
  })).id;
}

before(async () => {
  const role = await prisma.workspaceRole.create({ data: { name: `member-${run}`, permissions } });
  for (const name of ["ann", "bob"] as const) {
    ids[name] = (await prisma.user.create({ data: { name: `${name}-${run}`, email: `${name}-${run}@dash.invalid`, passwordHash: "x", roleId: role.id } })).id;
  }
  const team = async (letter: string, members: string[]) =>
    (await prisma.team.create({ data: { name: `${letter}-${run}`, identifier: `${letter}${run}`.toUpperCase(), members: { create: members.map((userId) => ({ userId })) } } })).id;
  teams.mine = await team("A", [ids.ann, ids.bob]);
  teams.other = await team("B", [ids.bob]);
});

after(async () => {
  await prisma.project.deleteMany({ where: ours });
  await prisma.team.deleteMany({ where: ours });
  await prisma.user.deleteMany({ where: ours });
  await prisma.workspaceRole.deleteMany({ where: ours });
  await prisma.$disconnect();
});

test("someone without issues or projects gets an empty dashboard", async () => {
  const { weeks, priorities, ...rest } = await getDashboard({ id: ids.ann, role: null });
  assert.deepEqual(rest, {
    counts: { open: 0, overdue: 0, soon: 0, blocked: 0, quiet: 0 }, attention: [], attentionTotal: 0, projects: [], projectTotal: 0,
    progress: { total: 0, done: 0, started: 0, partial: 0, cancelled: 0 },
  });
  assert.equal(weeks.length, WEEKS);
  assert.ok(weeks.every((w) => w.created === 0 && w.closed === 0));
  assert.deepEqual(priorities.map((p) => [p.priority, p.count]), [["Urgent", 0], ["High", 0], ["Medium", 0], ["Low", 0], ["No priority", 0]]);
});

test("counts only what is open, assigned and visible", async () => {
  const calm = await project("calm");
  const late = await project("late", { targetDate: fromDay(addDays(today(), -1)) });
  await project("empty", { targetDate: fromDay(addDays(today(), 30)) });
  await project("draft", { isDraft: true });
  await project("finished", { status: DEFAULT_PROJECT_STATUSES.find((s) => s.category === "completed")!.name });
  const hidden = await project("hidden", { teamId: teams.other });

  const plain = await issue(calm, null);
  const today0 = await issue(calm, 0);
  await issue(calm, 30);
  await issue(calm, -9, { status: "Shipped" });
  const overdue = await issue(late, -2);
  const worse = await issue(late, -5);
  await issue(late, -1, { to: "bob" });
  await issue(hidden, -1);
  const blocker = await issue(hidden, null, { to: "bob" });
  const blocked = await issue(calm, null, { blockers: [blocker, plain] });
  const done = await issue(calm, null, { status: "Shipped", to: "bob" });
  await issue(calm, null, { blockers: [done] });

  const { counts, attention, attentionTotal, projects, projectTotal } = await dashboard("ann");
  assert.deepEqual(counts, { open: 7, overdue: 2, soon: 1, blocked: 1, quiet: 0 });
  assert.deepEqual(attention.map((i) => i.id), [worse, overdue, today0, blocked]);
  assert.equal(attentionTotal, 4);
  assert.deepEqual(projects.map((p) => [p.name.split("-")[0], p.done, p.total, p.overdue, p.blocked, p.late]), [
    ["late", 0, 3, 3, 0, true],
    ["empty", 0, 0, 0, 0, false],
    ["calm", 2, 7, 0, 1, false],
  ]);
  assert.equal(projectTotal, 3);
  assert.ok((await dashboard("bob")).projects.some((p) => p.name.startsWith("hidden")));
});

test("long lists are cut, with the full number kept", async () => {
  const busy = await project("busy");
  for (let i = 0; i < 11; i++) await issue(busy, -20);
  const { attention, attentionTotal } = await dashboard("ann");
  assert.deepEqual([attention.length, attentionTotal], [10, 15]);
});

test("progress and priorities add up over every visible project", async () => {
  const before = await dashboard("ann");
  const id = await project("stages", {
    issueStatuses: {
      create: [
        { name: "Todo", isDefault: true, position: 0, category: "planned" },
        { name: "Doing", position: 1, category: "started" },
        { name: "Shipped", position: 2, category: "completed" },
        { name: "Dropped", position: 3, category: "canceled" },
      ],
    },
  });
  await issue(id, null);
  const urgent = await issue(id, null, { status: "Doing" });
  await prisma.issue.update({ where: { id: urgent }, data: { priority: "Urgent" } });
  await issue(id, null, { status: "Doing", to: "bob" });
  const urgentButClosed = await issue(id, null, { status: "Shipped" });
  await prisma.issue.update({ where: { id: urgentButClosed }, data: { priority: "Urgent" } });
  await issue(id, null, { status: "Dropped" });

  const now = await dashboard("ann");
  const stages = now.projects.find((p) => p.id === id)!;
  assert.deepEqual([stages.total, stages.done, stages.started, stages.partial, stages.cancelled], [4, 1, 2, 1, 1], "a cancelled issue doesn't count");
  const grown = (["total", "done", "started", "partial", "cancelled"] as const).map((key) => now.progress[key] - before.progress[key]);
  assert.deepEqual(grown, [4, 1, 2, 1, 1]);
  assert.equal(now.priorities[0].count, 1);
  assert.equal(now.priorities.reduce((n, p) => n + p.count, 0), now.counts.open);
});

test("an issue moves its project forward with every step of the workflow", async () => {
  const steps = ["Todo", "Doing", "Review", "Testing", "Shipped"];
  const id = await project("steps", {
    issueStatuses: { create: steps.map((name, i) => ({ name, position: i, category: i === 0 ? "planned" : i === 4 ? "completed" : "started" })) },
  });
  const only = await issue(id, null, { to: "bob" });
  const seen: number[] = [];
  for (const status of steps) {
    await prisma.issue.update({ where: { id: only }, data: { status } });
    const p = (await dashboard("ann")).projects.find((p) => p.id === id)!;
    seen.push(percentOf(p.done + p.partial, p.total));
    const report = await getProjectsStatusReport({ id: ids.ann, role: { permissions } } as never);
    assert.equal(report.find((r) => r.id === id)!.progressPct, seen.at(-1), "the report says the same");
  }
  assert.deepEqual(seen, [0, 25, 50, 75, 100]);
});

test("shares follow the order of the workflow, and percentages don't round to an end", () => {
  const status = (name: string, category: "planned" | "started" | "canceled", position: number) => ({ name, category, position, progress: null });
  const shares = issueShares([status("Second", "started", 5), status("New", "planned", 0), status("First", "started", 2), status("Dropped", "canceled", 1)]);
  assert.deepEqual(Object.fromEntries(shares), { Second: 2 / 3, New: 0, First: 1 / 3, Dropped: 1 });
  assert.deepEqual([percentOf(0, 0), percentOf(0, 9), percentOf(0.5, 1000), percentOf(999.5, 1000), percentOf(1000, 1000)], [0, 0, 1, 99, 100]);
});

test("weeks count when issues were created and closed", async () => {
  const before = (await dashboard("ann")).weeks;
  assert.ok(before.every((w) => fromDay(w.start).getUTCDay() === 0));
  assert.ok(before[WEEKS - 1].start <= today() && today() <= before[WEEKS - 1].end);

  // Its project is finished, which must not take it out of the past.
  const id = await project("weekly", { status: DEFAULT_PROJECT_STATUSES.find((s) => s.category === "completed")!.name });
  const hidden = await project("weekly-hidden", { teamId: teams.other });
  const draft = await project("weekly-draft", { isDraft: true });
  // Sunday 00:30 in Dhaka is still Saturday in UTC.
  const early = (week: number) => new Date(`${before[week].start}T00:30:00+06:00`);
  const late = (week: number) => new Date(`${before[week].end}T23:30:00+06:00`);
  const add = async (projectId: string, status: string, createdAt: Date, changes: [string, Date][] = []) => {
    const issueId = await issue(projectId, null, { status, to: "bob" });
    await prisma.issue.update({
      where: { id: issueId },
      data: { createdAt, activity: { create: changes.map(([toValue, at]) => ({ field: "status", toValue, createdAt: at })) } },
    });
  };
  const longAgo = new Date(early(0).getTime() - 3_600_000);
  await add(id, "Todo", early(0));
  await add(id, "Shipped", late(1));
  await add(id, "Shipped", longAgo, [["Shipped", early(2)], ["Todo", early(3)], ["Shipped", late(4)]]);
  await add(id, "Todo", longAgo, [["Shipped", early(5)], ["Todo", early(6)]]);
  await add(hidden, "Shipped", early(3));
  await add(draft, "Shipped", early(3));

  const weeks = (await dashboard("ann")).weeks.map((w, i) => [w.created - before[i].created, w.closed - before[i].closed]);
  assert.deepEqual(weeks, [[1, 0], [1, 1], [0, 0], [0, 0], [0, 1], [0, 0], [0, 0], [0, 0]]);
});

test("the issues behind a number are the ones it counted", async () => {
  const user = { id: ids.ann, role: { permissions } };
  const { projects, progress, weeks } = await getDashboard(user);
  const size = async (params: object) => (await getIssueScope(user, { ...params }))!.ids.size;

  assert.ok(progress.done > 0 && progress.started > 0);
  assert.equal(await size({ show: "done" }), progress.done);
  assert.equal(await size({ show: "started" }), progress.started);
  assert.equal(await size({ show: "waiting" }), progress.total - progress.done - progress.started);
  for (const p of projects) {
    assert.equal(await size({ show: "done", project: p.id }), p.done);
    assert.equal(await size({ show: "started", project: p.id }), p.started);
    assert.equal(await size({ show: "waiting", project: p.id }), p.total - p.done - p.started);
    assert.equal(await size({ show: "overdue", project: p.id }), p.overdue);
    assert.equal(await size({ show: "blocked", project: p.id }), p.blocked);
  }
  assert.ok(projects.some((p) => p.overdue > 0) && projects.some((p) => p.blocked > 0));
  for (const w of weeks) {
    assert.equal(await size({ created: w.start }), w.created);
    assert.equal(await size({ closed: w.start }), w.closed);
  }
  assert.ok(weeks.some((w) => w.closed > 0));
});

test("an address can't reach a hidden project, and nonsense shows everything", async () => {
  const hidden = await prisma.project.findFirstOrThrow({ where: { name: `hidden-${run}` } });
  const user = { id: ids.ann, role: { permissions } };
  const scope = await getIssueScope(user, { show: "overdue", project: hidden.id });
  assert.equal(scope!.ids.size, 0);
  assert.ok(!scope!.label.includes("hidden"));
  assert.ok((await getIssueScope({ ...user, id: ids.bob }, { show: "overdue", project: hidden.id }))!.ids.size > 0);
  for (const params of [{}, { show: "toString" }, { show: ["done"] }, { created: "2026-02-30" }, { closed: "x" }, { project: hidden.id }]) {
    assert.equal(await getIssueScope(user, params), null);
  }
});
