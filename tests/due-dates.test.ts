import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { getProjectIssues } from "@/lib/data";
import { addDays, dueLabel, dueState, fromDay, isDay, toDay, today } from "@/lib/due-dates";
import { MEMBER_GRANTS, VIEWER_GRANTS, serializeGrants } from "@/lib/grants";
import { sendDueReminders } from "@/lib/notify/due-reminders";
import { prisma } from "@/lib/prisma";
import * as issuesActions from "@/actions/issues";
import { unwrap } from "./unwrap";

const issues = unwrap(issuesActions);
const run = randomUUID().slice(0, 8);
const DAY = "2031-03-10";
// 10:00 in Dhaka.
const MORNING = new Date(`${DAY}T04:00:00Z`);
const minutesLater = (n: number) => new Date(MORNING.getTime() + n * 60_000);

// Clean up by name, never by an id: Prisma reads a missing id as "every row".
const ours = { name: { endsWith: run } };
const ids = {} as Record<"ann" | "bob" | "viewer" | "team" | "project", string>;
let sent: { chat_id: string; text: string }[] = [];
let answer: () => Response | Promise<Response>;

const ok = () => new Response("{}");
const signIn = async (userId: string) => {
  const { id } = await prisma.session.create({ data: { userId, expiresAt: new Date(Date.now() + 600_000) } });
  Object.assign(globalThis, { testSession: id });
};
const create = (dueDate: string | null, more: object = {}) =>
  issues.createIssue({ projectId: ids.project, title: `Issue ${randomUUID().slice(0, 6)}`, priority: "Medium", assigneeIds: [ids.ann], dueDate, ...more } as never);
const dueOf = async (id: string) => toDay((await prisma.issue.findUniqueOrThrow({ where: { id } })).dueDate);
const only = async () => (await prisma.issue.findFirstOrThrow({ where: { projectId: ids.project } })).id;

before(async () => {
  const role = async (name: string, grants: typeof MEMBER_GRANTS) =>
    (await prisma.workspaceRole.create({ data: { name: `due-${name}-${run}`, permissions: serializeGrants(grants) } })).id;
  const [member, viewer] = [await role("member", MEMBER_GRANTS), await role("viewer", VIEWER_GRANTS)];
  const person = async (name: string, roleId: string, telegram: boolean) =>
    (await prisma.user.create({
      data: { name: `${name}-${run}`, email: `${name}-${run}@due.invalid`, passwordHash: "x", roleId, telegramChatId: telegram ? `${name}-${run}` : null, notifyTelegram: telegram },
    })).id;
  ids.ann = await person("ann", member, true);
  ids.bob = await person("bob", member, true);
  ids.viewer = await person("viewer", viewer, false);
  ids.team = (await prisma.team.create({
    data: { name: `due-${run}`, identifier: `D${run}`.toUpperCase(), members: { create: [ids.ann, ids.bob, ids.viewer].map((userId) => ({ userId })) } },
  })).id;
  ids.project = (await prisma.project.create({ data: { name: `A <b> & c ${run}`, teamId: ids.team, creatorId: ids.bob, leadId: ids.bob } })).id;
  process.env.TELEGRAM_BOT_TOKEN = "test-token";
  globalThis.fetch = async (_url, init) => {
    const response = await answer();
    if (response.ok) sent.push(JSON.parse(String(init!.body)));
    return response;
  };
});

beforeEach(async () => {
  answer = ok;
  await prisma.issue.deleteMany({ where: { project: ours } });
  await prisma.user.updateMany({ where: ours, data: { dueRemindedOn: null } });
  await prisma.notification.deleteMany({ where: { user: ours } });
  await prisma.teamMember.upsert({ where: { teamId_userId: { teamId: ids.team, userId: ids.ann } }, create: { userId: ids.ann, teamId: ids.team }, update: {} });
  await signIn(ids.bob);
  sent = [];
});

after(async () => {
  const people = Object.values(ids);
  await prisma.notificationLog.deleteMany({ where: { OR: [{ recipientId: { in: people } }, { projectId: { in: people } }] } });
  await prisma.project.deleteMany({ where: ours });
  await prisma.team.deleteMany({ where: ours });
  await prisma.user.deleteMany({ where: ours });
  await prisma.workspaceRole.deleteMany({ where: { name: { contains: run } } });
  await prisma.$disconnect();
});

// Creating issues also sends the usual notifications; only reminders count here.
async function remind(now = MORNING) {
  await new Promise((resolve) => setTimeout(resolve, 150));
  sent = [];
  await sendDueReminders(now);
  return sent;
}

test("days are Dhaka days and only real ones count", () => {
  assert.equal(today(new Date("2031-03-09T17:59:00Z")), "2031-03-09");
  assert.equal(today(new Date("2031-03-09T18:00:00Z")), DAY);
  assert.equal(addDays("2031-12-31", 1), "2032-01-01");
  for (const bad of ["2031-02-30", "2031-13-01", "10/03/2031", "2031-3-1", "", null, 5]) assert.equal(isDay(bad), false, String(bad));

  const state = (dueDate: string | null, closed = false) => dueState({ dueDate, closed }, DAY);
  assert.deepEqual(["2031-03-09", DAY, "2031-03-13", "2031-03-14", null].map((d) => state(d)), ["overdue", "soon", "soon", "later", "none"]);
  assert.equal(state("2031-03-01", true), "later");
  assert.deepEqual(["2031-03-08", "2031-03-09", DAY, "2031-03-11", "2031-03-20", "2032-01-05"].map((d) => dueLabel(d, DAY)),
    ["2 days overdue", "1 day overdue", "Due today", "Due tomorrow", "Due Mar 20", "Due Jan 5, 2032"]);
});

test("small cards use short wording", () => {
  assert.deepEqual(["2031-03-07", DAY, "2031-03-11", "2031-03-13"].map((d) => dueLabel(d, DAY, true)), ["3d late", "Today", "Tomorrow", "Mar 13"]);
});

test("a due date can be set, changed and removed, and shows in the history once per change", async () => {
  await create("2031-03-12");
  const id = await only();
  assert.equal(await dueOf(id), "2031-03-12");
  await issues.updateIssue(id, { dueDate: "2031-03-15" });
  await issues.updateIssue(id, { dueDate: "2031-03-15" });
  await issues.updateIssue(id, { title: "Another title" });
  assert.equal(await dueOf(id), "2031-03-15");
  await issues.updateIssue(id, { dueDate: null });
  assert.equal(await dueOf(id), null);

  const history = await prisma.issueActivity.findMany({ where: { issueId: id, field: "dueDate" }, orderBy: { createdAt: "asc" } });
  assert.deepEqual(history.map((h) => [h.fromValue, h.toValue]), [["2031-03-12", "2031-03-15"], ["2031-03-15", null]]);
});

test("a wrong date is refused and changes nothing", async () => {
  await assert.rejects(create("2031-02-30"), /valid due date/);
  assert.equal(await prisma.issue.count({ where: { projectId: ids.project } }), 0);
  await create(DAY);
  const id = await only();
  await assert.rejects(issues.updateIssue(id, { dueDate: "soon", title: "Changed" }), /valid due date/);
  const issue = await prisma.issue.findUniqueOrThrow({ where: { id } });
  assert.equal(toDay(issue.dueDate), DAY);
  assert.notEqual(issue.title, "Changed");
});

test("someone who can't edit the issue can't change its due date", async () => {
  await create(DAY);
  const id = await only();
  await signIn(ids.viewer);
  await assert.rejects(issues.updateIssue(id, { dueDate: null }));
  assert.equal(await dueOf(id), DAY);
});

test("views carry the day and whether the issue is closed", async () => {
  await create(DAY);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: ids.bob }, include: { role: true } });
  const view = async () => (await getProjectIssues(ids.project, user as never))[0];
  assert.deepEqual([(await view()).dueDate, (await view()).closed], [DAY, false]);
  const done = await prisma.issueStatus.findFirstOrThrow({ where: { projectId: ids.project, category: "completed" } });
  await issues.updateIssue(await only(), { status: done.name });
  assert.equal((await view()).closed, true);
});

test("a reminder lists open issues that are overdue, or due today or tomorrow, once a day", async () => {
  await create("2031-03-07", { title: "Late <script>" });
  await create(DAY, { title: "Now" });
  await create("2031-03-11", { title: "Next" });
  await create("2031-03-12", { title: "Further away" });
  await create(null, { title: "Whenever" });
  await create(DAY, { title: "Finished" });
  const done = await prisma.issueStatus.findFirstOrThrow({ where: { projectId: ids.project, category: "completed" } });
  await prisma.issue.updateMany({ where: { projectId: ids.project, title: "Finished" }, data: { status: done.name } });

  const [message, ...others] = await remind();
  assert.equal(others.length, 0);
  assert.equal(message.chat_id, `ann-${run}`);
  for (const part of ["Late &lt;script&gt;", "3 days overdue", "Due today", "Due tomorrow", "A &lt;b&gt; &amp; c"]) assert.ok(message.text.includes(part), part);
  for (const part of ["Further away", "Whenever", "Finished", "<script>"]) assert.ok(!message.text.includes(part), part);
  assert.ok(message.text.indexOf("Late") < message.text.indexOf("Now") && message.text.indexOf("Now") < message.text.indexOf("Next"));

  assert.equal((await remind(minutesLater(10))).length, 0);
  assert.equal((await remind(minutesLater(24 * 60))).length, 1);
  assert.equal(await prisma.notificationLog.count({ where: { recipientId: ids.ann, event: "due_reminder", status: "sent" } }), 2);
});

test("two servers checking at the same time send one message", async () => {
  await create(DAY);
  await remind(new Date(`${DAY}T00:00:00Z`));
  await Promise.all(Array.from({ length: 6 }, () => sendDueReminders(MORNING)));
  assert.equal(sent.length, 1);
});

test("nothing is sent at night, without Telegram, or about a project they can't open any more", async () => {
  await create(DAY);
  assert.equal((await remind(new Date(`${DAY}T02:59:00Z`))).length, 0);
  assert.equal((await remind(new Date(`${DAY}T12:00:00Z`))).length, 0);

  await prisma.user.update({ where: { id: ids.ann }, data: { notifyTelegram: false } });
  assert.equal((await remind()).length, 0);
  await prisma.user.update({ where: { id: ids.ann }, data: { notifyTelegram: true } });

  await prisma.teamMember.delete({ where: { teamId_userId: { teamId: ids.team, userId: ids.ann } } });
  assert.equal((await remind()).length, 0);
});

test("an outage is retried, a refusal is not", async () => {
  await create(DAY);
  answer = () => {
    throw new Error("offline");
  };
  assert.equal((await remind()).length, 0);
  answer = () => new Response("busy", { status: 429 });
  assert.equal((await remind(minutesLater(10))).length, 0);
  answer = ok;
  assert.equal((await remind(minutesLater(20))).length, 1);

  await prisma.user.update({ where: { id: ids.ann }, data: { dueRemindedOn: null } });
  answer = () => new Response("bot was blocked by the user", { status: 403 });
  await remind();
  answer = ok;
  assert.equal((await remind(minutesLater(10))).length, 0);
  assert.equal(await prisma.notificationLog.count({ where: { recipientId: ids.ann, event: "due_reminder", status: "failed" } }), 1);
});

// Lives here because reminders cover everyone in the database: another test file
// running them at the same time would get in the way.
test("the Inbox gets one entry a day, replacing the unread one, also without Telegram", async () => {
  for (const day of ["2031-03-01", "2031-03-02", DAY, "2031-03-11", "2031-03-12"]) await create(day, { assigneeIds: [ids.ann, ids.viewer] });
  const due = async (id: string) => (await prisma.notification.findMany({ where: { userId: id, kind: "due" } })).map((n) => n.body);

  answer = () => new Response("busy", { status: 429 });
  await remind();
  answer = ok;
  assert.equal((await remind(minutesLater(10))).length, 1);
  assert.deepEqual([await due(ids.viewer), await due(ids.ann)], [["2 overdue · 1 due today · 1 due tomorrow"], ["2 overdue · 1 due today · 1 due tomorrow"]]);

  await remind(minutesLater(24 * 60));
  assert.deepEqual(await due(ids.viewer), ["3 overdue · 1 due today · 1 due tomorrow"]);

  await prisma.notification.deleteMany({ where: { user: ours } });
  await prisma.notificationMute.createMany({ data: [{ userId: ids.viewer, channel: "inbox", kind: "due" }, { userId: ids.ann, channel: "chat", kind: "due" }] });
  assert.equal((await remind(minutesLater(48 * 60))).length, 0);
  assert.deepEqual([(await due(ids.viewer)).length, (await due(ids.ann)).length], [0, 1]);
});
