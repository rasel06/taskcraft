import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { MAX_BULK_ISSUES, type BulkChange } from "@/lib/bulk-edit";
import { toDay } from "@/lib/due-dates";
import { MEMBER_GRANTS, serializeGrants } from "@/lib/grants";
import { prisma } from "@/lib/prisma";
import * as issuesActions from "@/actions/issues";
import { unwrap } from "./unwrap";

const issues = unwrap(issuesActions);
const run = randomUUID().slice(0, 8);
// Clean up by name, never by an id: Prisma reads a missing id as "every row".
const ours = { name: { endsWith: run } };
// Lead leads both teams' projects; Ann and Bob are in the first team, Zed only in the second.
const people = ["lead", "ann", "bob", "zed"] as const;
type Name = (typeof people)[number];
const ids = {} as Record<Name, string>;
let first = "";
let second = "";
let sent: { chat_id: string; text: string }[] = [];

const signIn = (name: Name | null) => Object.assign(globalThis, { testSession: name && `${name}-${run}` });
const load = (id: string) => prisma.issue.findUniqueOrThrow({ where: { id }, include: { assignees: true, activity: true } });
const history = async (id: string) => (await load(id)).activity.map((a) => a.field).filter((f) => f !== "created");
const assignees = async (id: string) => (await load(id)).assignees.map((a) => a.userId).sort();

async function team(name: string, members: Name[]) {
  return (await prisma.team.create({
    data: { name: `${name}-${run}`, identifier: `${name}${run}`.toUpperCase(), members: { create: members.map((p) => ({ userId: ids[p] })) } },
  })).id;
}
async function project(teamId: string, statuses: string[], isDraft = false) {
  return (await prisma.project.create({
    data: {
      name: `${randomUUID()}-${run}`, teamId, leadId: ids.lead, creatorId: ids.lead, isDraft,
      members: { create: { userId: ids.lead } },
      issueStatuses: { create: statuses.map((name, position) => ({ name, color: "#112233", category: "planned", position, isDefault: position === 0 })) },
    },
  })).id;
}
const create = async (projectId: string, more: object = {}) =>
  (await issues.createIssue({ projectId, title: "Bulk", priority: "Medium", status: "", ...more } as never)).id;

const teams = {} as Record<"one" | "two", string>;

before(async () => {
  const role = await prisma.workspaceRole.create({ data: { name: `bulk-${run}`, permissions: serializeGrants(MEMBER_GRANTS) } });
  for (const name of people) {
    ids[name] = (await prisma.user.create({
      data: { name: `${name}-${run}`, email: `${name}-${run}@bulk.invalid`, passwordHash: "x", roleId: role.id, telegramChatId: `${name}-${run}`, notifyTelegram: true },
    })).id;
    await prisma.session.create({ data: { id: `${name}-${run}`, userId: ids[name], expiresAt: new Date(Date.now() + 600_000) } });
  }
  teams.one = await team("B1", ["lead", "ann", "bob"]);
  teams.two = await team("B2", ["lead", "ann", "zed"]);
  process.env.TELEGRAM_BOT_TOKEN = "test-token";
  globalThis.fetch = async (_url, init) => {
    sent.push(JSON.parse(String(init!.body)));
    return new Response("{}");
  };
});

beforeEach(async () => {
  signIn("lead");
  first = await project(teams.one, ["Todo", "Doing"]);
  second = await project(teams.two, ["Todo", "Testing"]);
  await prisma.notificationMute.deleteMany({ where: { user: ours } });
});

after(async () => {
  await prisma.notificationLog.deleteMany({ where: { recipient: ours } });
  await prisma.team.deleteMany({ where: ours });
  await prisma.user.deleteMany({ where: ours });
  await prisma.workspaceRole.deleteMany({ where: ours });
  await prisma.$disconnect();
});

test("each kind of change reaches every issue, with history, and leaves the rest alone", async () => {
  const a = await create(first, { labels: ["red", "blue"], assigneeIds: [ids.ann] });
  const b = await create(first, { title: "Other", labels: ["Green"] });
  const both = [a, b];
  const change = async (c: BulkChange) => (await issues.updateIssues(both, c)).changed;

  assert.deepEqual(await change({ status: "Doing" }), both);
  assert.deepEqual(await change({ priority: "Urgent" }), both);
  assert.deepEqual(await change({ dueDate: "2031-03-10" }), both);
  assert.deepEqual(await change({ addAssigneeId: ids.bob }), both);
  assert.deepEqual(await change({ addLabel: "green" }), [a]);
  assert.deepEqual(await change({ removeLabel: "RED" }), [a]);

  const [one, two] = [await load(a), await load(b)];
  assert.deepEqual([one.title, one.status, one.priority, toDay(one.dueDate), one.labels], ["Bulk", "Doing", "Urgent", "2031-03-10", "blue,green"]);
  assert.deepEqual([two.title, two.status, two.priority, toDay(two.dueDate), two.labels], ["Other", "Doing", "Urgent", "2031-03-10", "Green"]);
  assert.deepEqual(await assignees(a), [ids.ann, ids.bob].sort());
  assert.deepEqual(await assignees(b), [ids.bob]);
  assert.deepEqual((await history(a)).sort(), ["assignees", "dueDate", "labels", "labels", "priority", "status"]);

  assert.deepEqual(await change({ removeAssigneeId: ids.ann }), [a]);
  assert.deepEqual(await assignees(a), [ids.bob]);
  assert.deepEqual(await change({ dueDate: null }), both);
  assert.equal((await load(a)).dueDate, null);
});

test("issues that already match are left untouched", async () => {
  const a = await create(first, { priority: "High" });
  const b = await create(first);
  const before = await load(a);
  assert.deepEqual(await issues.updateIssues([a, b, a], { priority: "High" }), { changed: [b], unchanged: [a], failed: [] });
  assert.deepEqual(await load(a), before);
});

test("refused issues are reported and don't hold back the others", async () => {
  signIn("ann");
  const mine = await create(first);
  signIn("lead");
  const theirs = await create(first);
  signIn("ann");
  const result = await issues.updateIssues([theirs, mine, "NOPE-1"], { priority: "Low" });
  assert.deepEqual(result.changed, [mine]);
  assert.deepEqual(result.failed.map((f) => f.id), [theirs, "NOPE-1"]);
  assert.match(result.failed[0].reason, /can edit this issue/);
  assert.equal((await load(theirs)).priority, "Medium");
  assert.deepEqual(await history(theirs), []);
  // Nothing worked, so the whole request fails. That holds for changes that would alter nothing, too.
  await assert.rejects(issues.updateIssues([theirs], { priority: "Medium" }), /can edit this issue/);
});

test("the rules of each issue's own project and team apply", async () => {
  const a = await create(first);
  const b = await create(second);
  const status = await issues.updateIssues([a, b], { status: "Doing" });
  assert.deepEqual([status.changed, status.failed.map((f) => f.id)], [[a], [b]]);
  assert.match(status.failed[0].reason, /"Doing" is not a status/);
  const assign = await issues.updateIssues([a, b], { addAssigneeId: ids.bob });
  assert.deepEqual([assign.changed, assign.failed.map((f) => f.id)], [[a], [b]]);

  const names = async (list: string[]) => (await issues.getBulkAssignees(list)).map((u) => u.name.split("-")[0]);
  assert.deepEqual(await names([a]), ["ann", "bob", "lead"]);
  assert.deepEqual(await names([a, b]), ["ann", "lead"]);
  assert.deepEqual(await names([await create(await project(teams.one, ["Todo"], true)), a]), ["lead"]);
  signIn("zed");
  await assert.rejects(issues.getBulkAssignees([a, b]), /don't have access/);
});

test("bad requests change nothing", async () => {
  const a = await create(first);
  const before = await load(a);
  const tooMany = Array.from({ length: MAX_BULK_ISSUES + 1 }, (_, i) => `X-${i}`);
  await assert.rejects(issues.updateIssues([], { priority: "High" }), /at least one/);
  await assert.rejects(issues.updateIssues("x" as never, { priority: "High" }), /at least one/);
  await assert.rejects(issues.updateIssues([...tooMany, a], { priority: "High" }), /up to 100/);
  await assert.rejects(issues.updateIssues([a], { priority: "Highest" }), /valid priority/);
  await assert.rejects(issues.updateIssues([a], { status: "" }), /Pick a status/);
  await assert.rejects(issues.updateIssues([a], { dueDate: "soon" }), /valid due date/);
  await assert.rejects(issues.updateIssues([a], { addLabel: "x".repeat(41) }), /40 characters/);
  await assert.rejects(issues.updateIssues([a], { addAssigneeId: ids.zed }), /to the project's team/);
  assert.deepEqual((await issues.updateIssues([a], { title: "Sneaky" } as never)).unchanged, [a]);
  assert.deepEqual(await load(a), before);
  signIn(null);
  await assert.rejects(issues.updateIssues([a], { priority: "High" }), /Not signed in/);
});

test("the Inbox has every issue, chat one message for each project", async () => {
  const list = [await create(first), await create(first), await create(second)];
  await prisma.notification.deleteMany({ where: { user: ours } });
  sent = [];
  await issues.updateIssues(list, { addAssigneeId: ids.ann });
  const entries = await prisma.notification.findMany({ where: { userId: ids.ann } });
  assert.deepEqual(entries.map((e) => [e.issueId, e.kind]).sort(), list.map((id) => [id, "assigned"]).sort());
  const toAnn = sent.filter((m) => m.chat_id === `ann-${run}`);
  assert.equal(toAnn.length, 2);
  const text = toAnn.find((m) => m.text.includes("2 Issues Updated"))!.text;
  assert.ok(text.includes(`${list[0]}, ${list[1]}`) && text.includes(`ann-${run}`) && !text.includes(list[2]));

  // The chat switch for assignments covers bulk edits as well.
  await prisma.notificationMute.create({ data: { userId: ids.bob, channel: "chat", kind: "assigned" } });
  sent = [];
  await issues.updateIssues(list.slice(0, 2), { addAssigneeId: ids.bob });
  assert.ok(sent.some((m) => m.chat_id === `ann-${run}`) && !sent.some((m) => m.chat_id === `bob-${run}`));
});
