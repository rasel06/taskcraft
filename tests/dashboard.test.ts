import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { getDashboard } from "@/lib/dashboard";
import { addDays, fromDay, today } from "@/lib/due-dates";
import { MEMBER_GRANTS, serializeGrants } from "@/lib/grants";
import { prisma } from "@/lib/prisma";
import { DEFAULT_PROJECT_STATUSES } from "@/lib/project-status";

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
  assert.deepEqual(await getDashboard({ id: ids.ann, role: null }), {
    counts: { open: 0, overdue: 0, soon: 0, blocked: 0, quiet: 0 }, attention: [], attentionTotal: 0, projects: [], projectTotal: 0,
  });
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
