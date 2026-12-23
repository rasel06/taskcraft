import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { NextRequest } from "next/server";
import { GET as searchRoute } from "@/app/api/search/route";
import { ADMIN_GRANTS, MANAGER_GRANTS, serializeGrants } from "@/lib/grants";
import { getAllVisibleIssues, getProjectsOverview, getTeamCycles } from "@/lib/data";
import { isAllowed } from "@/lib/policy";
import { prisma } from "@/lib/prisma";
import * as issuesActions from "@/actions/issues";
import * as projectsActions from "@/actions/projects";
import { unwrap } from "./unwrap";

const issues = unwrap(issuesActions);
const projects = unwrap(projectsActions);

const run = randomUUID().slice(0, 8);
const ours = { name: { endsWith: run } };
// Everyone but the admin is in the team, as a Manager. Only Mia was added to the draft.
const people = ["creator", "lead", "mia", "other", "admin"] as const;
type Name = (typeof people)[number];
const ids = {} as Record<Name, string>;
let team = "";
let cycle = "";
let draft = "";
let issue = "";
let posts: string[] = [];

const user = (name: Name) => prisma.user.findUniqueOrThrow({ where: { id: ids[name] }, include: { role: true } }) as never;
const signIn = (name: Name) => Object.assign(globalThis, { testSession: `${name}-${run}` });
const search = async (name: Name, q: string) => {
  signIn(name);
  const found = await (await searchRoute(new NextRequest(`http://localhost/api/search?q=${encodeURIComponent(q)}`))).json();
  return { issues: found.issues.map((i: { id: string }) => i.id), projects: found.projects.map((p: { id: string }) => p.id) };
};
const listed = async (name: Name, drafts: boolean) => (await getProjectsOverview(await user(name), { teamId: team, drafts })).map((p) => p.id);

before(async () => {
  const role = async (name: string, grants: typeof ADMIN_GRANTS) =>
    (await prisma.workspaceRole.create({ data: { name: `${name}-${run}`, permissions: serializeGrants(grants) } })).id;
  const [manager, admin] = [await role("manager", MANAGER_GRANTS), await role("admin", ADMIN_GRANTS)];
  for (const name of people) {
    ids[name] = (await prisma.user.create({
      data: { name: `${name}-${run}`, email: `${name}-${run}@draft.invalid`, passwordHash: "x", roleId: name === "admin" ? admin : manager },
    })).id;
    await prisma.session.create({ data: { id: `${name}-${run}`, userId: ids[name], expiresAt: new Date(Date.now() + 600_000) } });
  }
  team = (await prisma.team.create({
    data: { name: `draft-${run}`, identifier: `D${run}`.toUpperCase(), members: { create: people.filter((p) => p !== "admin").map((p) => ({ userId: ids[p] })) } },
  })).id;
  cycle = (await prisma.cycle.create({ data: { teamId: team, number: 1, startDate: new Date(0), targetDate: new Date(1) } })).id;
  process.env.SLACK_WEBHOOK_URL = "https://slack.invalid/hook";
  globalThis.fetch = async (_url, init) => {
    posts.push(String(init!.body));
    return new Response("ok");
  };
});

beforeEach(async () => {
  signIn("creator");
  draft = (await projects.createProject({
    name: `Secret Plan ${randomUUID()}-${run}`, teamId: team, leadId: ids.lead, memberIds: [ids.mia], priority: "High", isDraft: true, milestones: [],
  })).id;
  issue = (await issues.createIssue({ projectId: draft, title: `Hidden Task ${run}`, status: "", priority: "High", cycleId: cycle })).id;
});

after(async () => {
  delete process.env.SLACK_WEBHOOK_URL;
  const made = await prisma.project.findMany({ where: ours, select: { id: true } });
  await prisma.notificationLog.deleteMany({ where: { projectId: { in: made.map((p) => p.id) } } });
  await prisma.auditEvent.deleteMany({ where: { actorName: { endsWith: run } } });
  await prisma.team.deleteMany({ where: ours });
  await prisma.user.deleteMany({ where: ours });
  await prisma.workspaceRole.deleteMany({ where: ours });
  await prisma.$disconnect();
});

test("a draft is only for its creator, lead, members and roles that see everything", async () => {
  for (const name of people) {
    const sees = name !== "other";
    const who = await user(name);
    assert.equal(await isAllowed(who, { action: "project.read", projectId: draft }), sees, name);
    assert.equal(await isAllowed(who, { action: "issue.update", issueId: issue }), sees, name);
    assert.equal(await isAllowed(who, { action: "comment.create", issueId: issue }), sees, name);
    assert.equal((await listed(name, true)).includes(draft), sees, name);
    assert.equal((await getAllVisibleIssues(who)).some((i) => i.id === issue), sees, name);
    assert.equal((await getTeamCycles(team, who))[0].issueCount > 0, sees, name);
    assert.equal((await search(name, issue)).issues.includes(issue), sees, name);
    assert.ok(!(await listed(name, false)).includes(draft), `${name}: drafts stay off roadmaps`);
  }
});

test("publishing opens it to the team, once", async () => {
  signIn("other");
  await assert.rejects(projects.publishProject(draft), /don't have permission/);
  signIn("lead");
  await projects.publishProject(draft);
  assert.ok(await isAllowed(await user("other"), { action: "project.read", projectId: draft }));
  assert.ok((await listed("other", false)).includes(draft));
  await assert.rejects(projects.publishProject(draft), /already published/);
});

test("drafts stay out of the shared Slack channel until they are published", async () => {
  posts = [];
  signIn("lead");
  await issues.updateIssue(issue, { priority: "Low" });
  await projects.updateProject(draft, { description: "new" });
  assert.deepEqual(posts, []);
  assert.ok((await prisma.notification.count({ where: { userId: ids.mia, projectId: draft } })) > 0, "members still hear about it");
  await projects.publishProject(draft);
  assert.equal(posts.length, 1);
  assert.match(posts[0], /Published/);
});

test("issues in a draft are only assigned to people who can open it", async () => {
  signIn("lead");
  await assert.rejects(issues.updateIssue(issue, { assigneeIds: [ids.other] }), /is a draft. Add other-/);
  await issues.updateIssue(issue, { assigneeIds: [ids.creator, ids.lead, ids.mia] });

  // Someone assigned earlier who has left the project isn't told anything either.
  await projects.removeProjectMember(draft, ids.mia);
  await prisma.notification.deleteMany({ where: { userId: ids.mia } });
  await issues.updateIssue(issue, { priority: "Medium" });
  assert.equal(await prisma.notification.count({ where: { userId: ids.mia } }), 0);

  await projects.publishProject(draft);
  await issues.updateIssue(issue, { assigneeIds: [ids.creator, ids.lead, ids.mia, ids.other] });
});

test("search ignores capital letters", async () => {
  for (const q of [`hidden task ${run}`, `HIDDEN TASK ${run}`, issue.toLowerCase()]) assert.ok((await search("mia", q)).issues.includes(issue), q);
  assert.ok((await search("mia", "secret plan")).projects.length > 0);
  assert.deepEqual((await search("other", "SECRET PLAN")).projects.filter((id: string) => id === draft), []);
});
