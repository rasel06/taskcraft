import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { ADMIN_GRANTS, MANAGER_GRANTS, MEMBER_GRANTS, serializeGrants, type Grants } from "@/lib/grants";
import { getProjectSetups } from "@/lib/data";
import { prisma } from "@/lib/prisma";

const run = randomUUID().slice(0, 8);
const ours = { name: { endsWith: run } };
const grants = { admin: ADMIN_GRANTS, manager: MANAGER_GRANTS, member: MEMBER_GRANTS } as const;
type Name = keyof typeof grants;
const ids = {} as Record<Name, string>;
let project = "";

const setups = (name: Name, change: Partial<Grants> = {}) =>
  getProjectSetups({ id: ids[name], role: { permissions: serializeGrants({ ...grants[name], ...change }) } } as never, [project]);

before(async () => {
  for (const name of Object.keys(grants) as Name[]) {
    ids[name] = (await prisma.user.create({ data: { name: `${name}-${run}`, email: `${name}-${run}@setup.invalid`, passwordHash: "x" } })).id;
  }
  const team = await prisma.team.create({
    data: { name: `setup-${run}`, identifier: `S${run}`.toUpperCase(), members: { create: [{ userId: ids.manager }, { userId: ids.member }] } },
  });
  project = (await prisma.project.create({
    data: {
      name: `setup-${run}`, teamId: team.id, leadId: ids.manager, creatorId: ids.manager,
      issueStatuses: { create: [{ name: "Done", position: 1, category: "completed" }, { name: "Todo", position: 0, isDefault: true }] },
      milestones: { create: { name: "Beta", description: "First try" } },
      issues: { create: [1, 2].map((number) => ({ id: `S${run}-${number}`, number, title: "x", status: "Todo" })) },
    },
  })).id;
});

after(async () => {
  await prisma.team.deleteMany({ where: ours });
  await prisma.user.deleteMany({ where: ours });
  await prisma.$disconnect();
});

test("editing starts from the project's own workflow and milestones", async () => {
  const { workflow, milestones, can } = (await setups("admin"))[project];
  assert.deepEqual(workflow.map((s) => [s.name, s.isDefault, s.issues]), [["Todo", true, 2], ["Done", false, 0]]);
  assert.deepEqual(milestones.map((m) => [m.name, m.description]), [["Beta", "First try"]]);
  assert.ok(Object.values(can).every(Boolean));
});

test("it says what the role allows, and leaves out projects the person can't edit", async () => {
  assert.deepEqual((await setups("manager", { "issue_status.update": undefined, "issue_status.delete": undefined, "milestone.delete": undefined }))[project].can, {
    changeWorkflow: false, removeStatus: false, createMilestone: true, editMilestone: true, removeMilestone: false,
  });
  assert.deepEqual(await setups("member"), {});
});
