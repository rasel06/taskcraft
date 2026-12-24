import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { GET as unreadRoute } from "@/app/api/inbox/unread/route";
import { MEMBER_GRANTS, serializeGrants } from "@/lib/grants";
import { countUnread, getInbox } from "@/lib/inbox";
import { formatIssueChanges } from "@/lib/notify/format";
import { NOTIFICATION_KINDS } from "@/lib/notify/kinds";
import { prisma } from "@/lib/prisma";
import * as commentsActions from "@/actions/comments";
import * as inboxActions from "@/actions/inbox";
import * as issuesActions from "@/actions/issues";
import * as projectsActions from "@/actions/projects";
import * as teamsActions from "@/actions/teams";
import { unwrap } from "./unwrap";

const comments = unwrap(commentsActions);
const inbox = unwrap(inboxActions);
const issues = unwrap(issuesActions);
const projects = unwrap(projectsActions);
const teams = unwrap(teamsActions);

const run = randomUUID().slice(0, 8);
// Clean up by name, never by an id: Prisma reads a missing id as "every row".
const ours = { name: { endsWith: run } };
// Lead leads the team and project; Ann and Bob are in the team; Mia is also a project member.
const people = ["lead", "ann", "bob", "mia"] as const;
type Name = (typeof people)[number];
const ids = {} as Record<Name, string>;
let team = "";
let project = "";
let sent: string[] = [];

const user = (name: Name) => prisma.user.findUniqueOrThrow({ where: { id: ids[name] }, include: { role: true } });
const signIn = (name: Name | null) => Object.assign(globalThis, { testSession: name && `${name}-${run}` });
const entries = async (name: Name, unreadOnly = true) => (await getInbox(await user(name), { unreadOnly, page: 1 })).items;
const lines = async (name: Name, unreadOnly = true) => (await entries(name, unreadOnly)).map((n) => `${n.kind}: ${n.text}`);
const create = (assigneeIds: string[] = []) => issues.createIssue({ projectId: project, title: "Fix <it>", priority: "Medium", assigneeIds } as never);
const clear = () => prisma.notification.deleteMany({ where: { user: ours } });

before(async () => {
  const role = await prisma.workspaceRole.create({ data: { name: `inbox-${run}`, permissions: serializeGrants(MEMBER_GRANTS) } });
  for (const name of people) {
    ids[name] = (await prisma.user.create({
      data: { name: `${name}-${run}`, email: `${name}-${run}@inbox.invalid`, passwordHash: "x", roleId: role.id, telegramChatId: `${name}-${run}`, notifyTelegram: true },
    })).id;
    await prisma.session.create({ data: { id: `${name}-${run}`, userId: ids[name], expiresAt: new Date(Date.now() + 600_000) } });
  }
  team = (await prisma.team.create({
    data: { name: `inbox-${run}`, identifier: `I${run}`.toUpperCase(), leadId: ids.lead, members: { create: people.map((p) => ({ userId: ids[p] })) } },
  })).id;
  process.env.TELEGRAM_BOT_TOKEN = "test-token";
  globalThis.fetch = async (_url, init) => {
    sent.push(JSON.parse(String(init!.body)).chat_id);
    return new Response("{}");
  };
});

beforeEach(async () => {
  project = (await prisma.project.create({
    data: { name: `${randomUUID()}-${run}`, teamId: team, leadId: ids.lead, creatorId: ids.lead, members: { create: [ids.lead, ids.mia].map((userId) => ({ userId })) } },
  })).id;
  await prisma.notificationMute.deleteMany({ where: { user: ours } });
  for (const p of people) {
    const key = { teamId: team, userId: ids[p] };
    await prisma.teamMember.upsert({ where: { teamId_userId: key }, create: key, update: {} });
  }
  await clear();
  sent = [];
});

after(async () => {
  await prisma.notificationLog.deleteMany({ where: { recipient: ours } });
  await prisma.auditEvent.deleteMany({ where: { actorName: { endsWith: run } } });
  await prisma.team.deleteMany({ where: ours });
  await prisma.user.deleteMany({ where: ours });
  await prisma.workspaceRole.deleteMany({ where: ours });
  await prisma.$disconnect();
});

test("each person reads what an issue change means to them, and their own is already read", async () => {
  signIn("ann");
  const issue = await create([ids.bob]);
  assert.deepEqual(await lines("bob"), ["assigned: assigned you to the new issue"]);
  assert.deepEqual(await lines("mia"), ["project: created"]);
  const [entry] = await entries("bob");
  assert.equal(entry.subject, `${issue.id} Fix <it>`);
  assert.equal(entry.actor?.name, `ann-${run}`);
  assert.equal(entry.href, `/projects/${project}?issue=${issue.id}`);

  await clear();
  signIn("lead");
  await issues.updateIssue(issue.id, { priority: "High", assigneeIds: [ids.bob, ids.mia] });
  assert.deepEqual(await lines("mia"), ["assigned: assigned you to"]);
  assert.deepEqual(await lines("bob"), ["issue: updated"]);
  // Ann only wrote the issue: Inbox yes, chat no, as before.
  assert.deepEqual(await lines("ann"), ["issue: updated"]);
  assert.match((await entries("ann"))[0].body!, /^Priority: Medium → High\nAssignees: /);
  assert.deepEqual(await lines("lead"), []);
  assert.deepEqual((await entries("lead", false)).map((n) => [n.mine, n.read]), [[true, true]]);
  assert.ok(!sent.slice(-3).includes(`ann-${run}`));
});

test("comments reach the people on the issue and in the thread, never their writer", async () => {
  signIn("ann");
  const issue = await create([ids.bob]);
  await clear();
  sent = [];
  signIn("mia");
  const top = await comments.addComment(issue.id, "Any news?");
  assert.deepEqual(await lines("ann"), ["comment: commented on"]);
  assert.deepEqual(await lines("bob"), ["comment: commented on"]);
  assert.deepEqual(await lines("mia", false), []);
  assert.deepEqual(sent, []);

  await clear();
  signIn("bob");
  await comments.addComment(issue.id, "Soon", top.id);
  assert.deepEqual(await lines("mia"), ["comment: replied to you on"]);
  assert.deepEqual(await lines("ann"), ["comment: replied on"]);
  assert.deepEqual(sent, [`mia-${run}`]);

  // What was said is gone from the Inbox too once the comment is deleted.
  await prisma.issueComment.delete({ where: { id: top.id } });
  assert.deepEqual(await lines("mia", false), []);
});

test("projects and teams: people are told about themselves in their own words", async () => {
  signIn("lead");
  await projects.addProjectMember(project, ids.ann);
  assert.deepEqual(await lines("ann"), ["project: added you to the project"]);
  assert.deepEqual(await lines("mia"), [`project: added ann-${run} to the project`]);
  await clear();
  await projects.updateProject(project, { description: "New" });
  assert.deepEqual((await entries("mia")).map((n) => n.body), ["Description updated"]);
  await clear();
  await teams.removeTeamMember(team, ids.bob);
  assert.deepEqual((await entries("bob")).map((n) => [n.text, n.href]), [["removed you from the team", null]]);
});

test("switches turn off one kind on one channel for one person", async () => {
  signIn("bob");
  await inbox.setNotificationPreference("inbox", "assigned", false);
  await inbox.setNotificationPreference("inbox", "assigned", false);
  signIn("ann");
  await create([ids.bob, ids.mia]);
  assert.deepEqual([await lines("bob"), await lines("mia")], [[], ["assigned: assigned you to the new issue"]]);
  assert.ok(sent.includes(`bob-${run}`));

  signIn("bob");
  await inbox.setNotificationPreference("inbox", "assigned", true);
  await inbox.setNotificationPreference("chat", "assigned", false);
  sent = [];
  signIn("ann");
  await create([ids.bob, ids.mia]);
  assert.equal((await lines("bob")).length, 1);
  assert.ok(!sent.includes(`bob-${run}`) && sent.includes(`mia-${run}`));
  await assert.rejects(inbox.setNotificationPreference("email" as never, "assigned", false), /Unknown/);
  await assert.rejects(inbox.setNotificationPreference("inbox", "nope" as never, false), /Unknown/);
});

test("reading: one, all, by opening the issue, and never someone else's", async () => {
  signIn("ann");
  const first = await create([ids.bob]);
  await create([ids.bob]);
  const [entry] = await entries("bob");
  signIn("mia");
  await inbox.setNotificationRead(entry.id, true);
  await inbox.markAllNotificationsRead();
  assert.equal(await countUnread(await user("bob")), 2);

  signIn("bob");
  assert.deepEqual(await (await unreadRoute()).json(), { count: 2 });
  await commentsActions.markIssueViewed(first.id);
  assert.equal(await countUnread(await user("bob")), 1);
  await inbox.setNotificationRead(entry.id, true);
  assert.equal(await countUnread(await user("bob")), 0);
  await inbox.setNotificationRead(entry.id, false);
  assert.equal(await countUnread(await user("bob")), 1);
  await inbox.markAllNotificationsRead();
  assert.equal(await countUnread(await user("bob")), 0);
  signIn(null);
  assert.equal((await unreadRoute()).status, 401);
});

test("losing access to a project hides what the Inbox says about it", async () => {
  signIn("ann");
  await create([ids.bob]);
  await prisma.teamMember.deleteMany({ where: { teamId: team, userId: ids.bob } });
  assert.deepEqual(await lines("bob", false), []);
  assert.equal(await countUnread(await user("bob")), 0);
});

test("change text is safe for Telegram and plain in the Inbox", async () => {
  const text = await formatIssueChanges([{ field: "title", from: "a < b", to: "b & c" }, { field: "status", from: "Todo", to: "Done" }, { field: "description", from: "x", to: "y" }]);
  assert.equal(text.plain, "Title: a < b → b & c\nStatus: Todo → Done\nDescription updated");
  assert.equal(text.tg, "<b>Title</b>: a &lt; b → <b>b &amp; c</b>\n<b>Status</b>: 🟡 Todo → <b>🟢 Done</b>\n<b>Description</b> updated");
  assert.equal(new Set(NOTIFICATION_KINDS.map((k) => k.key)).size, 5);
});
