import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { MANAGER_GRANTS, serializeGrants } from "@/lib/grants";
import { getMembersReport, getProjectsOverview } from "@/lib/data";
import { projectRecipients } from "@/lib/notify/recipients";
import { isAllowed } from "@/lib/policy";
import { prisma } from "@/lib/prisma";
import * as projectsActions from "@/actions/projects";
import { unwrap } from "./unwrap";

const projects = unwrap(projectsActions);
const run = randomUUID().slice(0, 8);
const ours = { name: { endsWith: run } };
const people = ["cleo", "lead", "mia"] as const;
type Name = (typeof people)[number];
const ids = {} as Record<Name, string>;
let team = "";

const nameOf = (id: string) => people.find((name) => ids[name] === id);
const cleo = () => prisma.user.findUniqueOrThrow({ where: { id: ids.cleo }, include: { role: true } }) as never;
const members = async (projectId: string) =>
  (await prisma.projectMember.findMany({ where: { projectId } })).map((m) => `${nameOf(m.userId)} ${m.role}`).sort();
const told = async (projectId: string) => (await projectRecipients(projectId)).map((u) => nameOf(u.id)).sort();
const create = async (leadId: string, memberIds: string[], isDraft = false) =>
  (await projects.createProject({ name: `${randomUUID()}-${run}`, teamId: team, leadId, memberIds, priority: "High", isDraft, milestones: [] })).id;

before(async () => {
  const role = await prisma.workspaceRole.create({ data: { name: `manager-${run}`, permissions: serializeGrants(MANAGER_GRANTS) } });
  for (const name of people) {
    ids[name] = (await prisma.user.create({ data: { name: `${name}-${run}`, email: `${name}-${run}@creator.invalid`, passwordHash: "x", roleId: role.id } })).id;
  }
  await prisma.session.create({ data: { id: `cleo-${run}`, userId: ids.cleo, expiresAt: new Date(Date.now() + 600_000) } });
  Object.assign(globalThis, { testSession: `cleo-${run}` });
  team = (await prisma.team.create({
    data: { name: `creator-${run}`, identifier: `C${run}`.toUpperCase(), members: { create: people.map((p) => ({ userId: ids[p] })) } },
  })).id;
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

test("the creator is never made a member, but keeps their access", async () => {
  const id = await create(ids.lead, [ids.cleo, ids.mia], true);
  assert.deepEqual(await members(id), ["lead ADMIN", "mia MEMBER"]);
  assert.deepEqual(await told(id), ["lead", "mia"]);
  await assert.rejects(projects.addProjectMember(id, ids.cleo), /created this project/);
  for (const action of ["project.read", "project.update", "project.delete", "issue.create"] as const) {
    assert.equal(await isAllowed(await cleo(), { action, projectId: id }), true, action);
  }
});

test("a creator can lead and hand over without becoming a member", async () => {
  const id = await create(ids.cleo, [ids.mia]);
  assert.deepEqual(await members(id), ["mia MEMBER"]);
  assert.deepEqual(await told(id), ["cleo", "mia"]);

  await projects.updateProject(id, { leadId: ids.lead });
  assert.deepEqual(await members(id), ["lead ADMIN", "mia MEMBER"]);
  await projects.updateProject(id, { leadId: ids.cleo });
  assert.deepEqual(await members(id), ["lead MEMBER", "mia MEMBER"], "any other old lead stays as a member");
});

test("a row from before the rule doesn't count", async () => {
  const report = async () => (await getMembersReport()).find((u) => u.id === ids.cleo)!.projectCount;
  const before = await report();
  const id = await create(ids.lead, []);
  await prisma.projectMember.create({ data: { projectId: id, userId: ids.cleo } });

  const listed = (await getProjectsOverview(await cleo())).find((p) => p.id === id)!;
  assert.deepEqual([listed.creatorId, listed.memberIds.map(nameOf)], [ids.cleo, ["lead"]]);
  assert.deepEqual(await told(id), ["lead"]);
  assert.equal(await report(), before);

  await projects.updateProject(id, { leadId: ids.mia });
  assert.deepEqual(await members(id), ["lead MEMBER", "mia ADMIN"], "changing the lead clears it");
});
