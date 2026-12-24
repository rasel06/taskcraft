import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { ADMIN_GRANTS, serializeGrants } from "@/lib/grants";
import { getIssueOptions, getLabelUsage, getProjectIssues, getResponseLimits } from "@/lib/data";
import { prisma } from "@/lib/prisma";
import * as commentsActions from "@/actions/comments";
import * as optionsActions from "@/actions/issue-options";
import * as issuesActions from "@/actions/issues";
import { unwrap } from "./unwrap";

const comments = unwrap(commentsActions);
const options = unwrap(optionsActions);
const issues = unwrap(issuesActions);

const run = randomUUID().slice(0, 8);
// Clean up by name, never by an id: Prisma reads a missing id as "every row".
const ours = { name: { contains: run } };
const L = (name: string) => `${name}-${run}`;
const color = "#112233";
let admin = "";
let project = "";

const create = (labels: string[], more: object = {}) => issues.createIssue({ projectId: project, title: "x", priority: "Low", labels, ...more } as never);
const labelsOf = async (id: string) => (await prisma.issue.findUniqueOrThrow({ where: { id } })).labels;
const labelId = async (name: string) => (await prisma.issueLabel.findUniqueOrThrow({ where: { name } })).id;
const view = async (id: string) => {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: admin }, include: { role: true } });
  return (await getProjectIssues(project, user)).find((i) => i.id === id)!;
};

before(async () => {
  const role = await prisma.workspaceRole.create({ data: { name: L("options"), permissions: serializeGrants(ADMIN_GRANTS) } });
  admin = (await prisma.user.create({ data: { name: L("admin"), email: `${run}@options.invalid`, passwordHash: "x", roleId: role.id } })).id;
  await prisma.session.create({ data: { id: L("s"), userId: admin, expiresAt: new Date(Date.now() + 600_000) } });
  const team = await prisma.team.create({ data: { name: L("team"), identifier: `O${run}`.toUpperCase(), members: { create: { userId: admin } } } });
  project = (await prisma.project.create({ data: { name: L("project"), teamId: team.id, leadId: admin, creatorId: admin } })).id;
  Object.assign(globalThis, { testSession: L("s") });
});

beforeEach(async () => {
  await prisma.issueLabel.deleteMany({ where: ours });
  await prisma.issueTemplate.deleteMany({ where: ours });
});

after(async () => {
  await prisma.issueLabel.deleteMany({ where: ours });
  await prisma.issueTemplate.deleteMany({ where: ours });
  await prisma.auditEvent.deleteMany({ where: { actorName: { contains: run } } });
  await prisma.team.deleteMany({ where: ours });
  await prisma.user.deleteMany({ where: ours });
  await prisma.workspaceRole.deleteMany({ where: ours });
  await prisma.$disconnect();
});

test("labels are tidied, and take the shared label's spelling", async () => {
  await options.createLabel({ name: ` ${L("Bug")} `, color: "#AABBCC" });
  const issue = await create([L("bug"), " own ", "a,b", "", "OWN", L("BUG")]);
  assert.equal(await labelsOf(issue.id), `${L("Bug")},own,a,b`);
  await issues.updateIssue(issue.id, { labels: ["own"] });
  assert.equal(await labelsOf(issue.id), "own");
  await assert.rejects(issues.updateIssue(issue.id, { labels: ["x".repeat(41)] }), /40 characters/);
  await assert.rejects(issues.updateIssue(issue.id, { labels: "own" as never }), /valid labels/);
});

test("label names are unique whatever the capitals, and valid", async () => {
  await options.createLabel({ name: L("Bug"), color });
  await assert.rejects(options.createLabel({ name: L("BUG"), color }), /already exists/);
  await assert.rejects(options.createLabel({ name: "a,b", color }), /comma/);
  await assert.rejects(options.createLabel({ name: "  ", color }), /required/);
  await assert.rejects(options.createLabel({ name: L("x"), color: "red" }), /valid color/);
  // Changing only the capitals of its own name is fine.
  await options.updateLabel(await labelId(L("Bug")), { name: L("bUG"), color });
});

test("renaming a label follows through to issues and templates, exactly and once", async () => {
  await options.createLabel({ name: L("old"), color });
  const both = await create([L("old"), "keep", L("new")]);
  const longer = await create([`${L("old")}er`]);
  const { updatedAt } = await prisma.issue.findUniqueOrThrow({ where: { id: both.id } });
  await options.createTemplate({ name: L("t"), title: "", description: "", priority: "Low", labels: [L("old")] });
  await options.updateLabel(await labelId(L("old")), { name: L("new"), color });
  const after = await prisma.issue.findUniqueOrThrow({ where: { id: both.id } });
  assert.equal(after.labels, `${L("new")},keep`);
  assert.deepEqual(after.updatedAt, updatedAt);
  assert.equal(await labelsOf(longer.id), `${L("old")}er`);
  assert.equal((await prisma.issueTemplate.findUniqueOrThrow({ where: { name: L("t") } })).labels, L("new"));
  assert.equal((await getLabelUsage())[L("new")], 1);
});

test("sharing a name adopts issues already using it; deleting it leaves them alone", async () => {
  const issue = await create([L("legacy")]);
  await options.createLabel({ name: L("Legacy"), color });
  assert.equal(await labelsOf(issue.id), L("Legacy"));
  await options.deleteLabel(await labelId(L("Legacy")));
  assert.equal(await labelsOf(issue.id), L("Legacy"));
  assert.ok(!(await getIssueOptions()).labels.some((l) => l.name === L("Legacy")));
  assert.equal(await prisma.auditEvent.count({ where: { action: "label.deleted", targetName: L("Legacy") } }), 1);
});

test("templates are validated and listed by name", async () => {
  const base = { title: " Bug: ", description: "Steps", priority: "High", labels: ["a", "A"] };
  await options.createTemplate({ ...base, name: L("b") });
  await options.createTemplate({ ...base, name: L("a") });
  const mine = (await getIssueOptions()).templates.filter((t) => t.name.includes(run));
  assert.deepEqual(mine.map((t) => [t.name, t.title, t.labels]), [[L("a"), "Bug:", "a"], [L("b"), "Bug:", "a"]]);
  await assert.rejects(options.createTemplate({ ...base, name: L("A") }), /already exists/);
  await assert.rejects(options.updateTemplate(mine[0].id, { ...base, name: L("b") }), /already exists/);
  await assert.rejects(options.createTemplate({ ...base, name: L("c"), priority: "Sky" }), /valid priority/);
  await options.deleteTemplate(mine[0].id);
  await assert.rejects(options.updateTemplate(mine[0].id, { ...base, name: L("z") }), /not found/);
});

test("open issues without activity for too long are marked until something happens", async () => {
  const saved = await prisma.responseLimit.findMany();
  try {
    await options.setResponseLimit("Urgent", 24);
    const [late, fresh, other] = [await create([], { priority: "Urgent" }), await create([], { priority: "Urgent" }), await create([], { priority: "High" })];
    const age = (id: string, hours: number) => prisma.issueActivity.updateMany({ where: { issueId: id }, data: { createdAt: new Date(Date.now() - hours * 3_600_000 - 60_000) } });
    await Promise.all([age(late.id, 30), age(fresh.id, 23), age(other.id, 500)]);
    assert.deepEqual((await view(late.id)).quiet, { hours: 30, limit: 24 });
    assert.deepEqual([(await view(fresh.id)).quiet, (await view(other.id)).quiet], [null, null]);

    await comments.addComment(late.id, "On it");
    assert.equal((await view(late.id)).quiet, null);

    await age(late.id, 30);
    const done = await prisma.issueStatus.findFirstOrThrow({ where: { projectId: project, category: "completed" } });
    await prisma.issue.update({ where: { id: late.id }, data: { status: done.name } });
    assert.equal((await view(late.id)).quiet, null);

    await options.setResponseLimit("Urgent", null);
    assert.equal((await getResponseLimits()).Urgent, undefined);
    for (const hours of [0, 721, 1.5, NaN]) await assert.rejects(options.setResponseLimit("Urgent", hours), /between/);
    await assert.rejects(options.setResponseLimit("Sky", 5), /valid priority/);
  } finally {
    await prisma.responseLimit.deleteMany({ where: { priority: "Urgent" } });
    for (const limit of saved) await prisma.responseLimit.upsert({ where: { priority: limit.priority }, create: limit, update: {} });
  }
});
