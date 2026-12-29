import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { getIssueStatusPresets, getProjectIssues, getProjectsStatusReport, getTeamCycles } from "@/lib/data";
import { getDashboard, getIssueScope } from "@/lib/dashboard";
import { ADMIN_GRANTS, MEMBER_GRANTS, serializeGrants } from "@/lib/grants";
import { prisma } from "@/lib/prisma";
import { issueShares, issueStanding, percentDone, progressOf, statusLookup, type IssueStatusDef } from "@/lib/project-status";
import * as issuesActions from "@/actions/issues";
import * as presetActions from "@/actions/issue-status-presets";
import * as projectActions from "@/actions/projects";
import { unwrap } from "./unwrap";

const issues = unwrap(issuesActions);
const presets = unwrap(presetActions);
const projects = unwrap(projectActions);
const run = randomUUID().slice(0, 8);
const ours = { name: { endsWith: run } };
const people = ["admin", "member"] as const;
type Name = (typeof people)[number];
const ids = {} as Record<Name, string>;
let team = "";
let project = "";
let sent: string[] = [];

const signIn = (name: Name) => Object.assign(globalThis, { testSession: `${name}-${run}` });
const user = (name: Name) => prisma.user.findUniqueOrThrow({ where: { id: ids[name] }, include: { role: true } });

const STEPS = [["Todo", "planned"], ["Doing", "started"], ["Review", "started"], ["Testing", "started"], ["Done", "completed"], ["Dropped", "canceled"]] as const;
const newProject = async () =>
  (await prisma.project.create({
    data: {
      name: `${randomUUID()}-${run}`, teamId: team, leadId: ids.admin, creatorId: ids.admin,
      members: { create: { userId: ids.member } },
      issueStatuses: { create: STEPS.map(([name, category], position) => ({ name, category, position, isDefault: position === 0 })) },
    },
  })).id;
const statusId = async (name: string, projectId = project) => (await prisma.issueStatus.findFirstOrThrow({ where: { projectId, name } })).id;
const create = async (status: string, more: object = {}, projectId = project) =>
  (await issues.createIssue({ projectId, title: "Step", priority: "Medium", status, ...more } as never)).id;
const shown = async (id: string, projectId = project) => {
  const issue = (await getProjectIssues(projectId, (await user("admin")) as never)).find((i) => i.id === id)!;
  return [Math.round(issue.share * 100), issue.ownProgress];
};

before(async () => {
  for (const name of people) {
    const role = await prisma.workspaceRole.create({ data: { name: `${name}-${run}`, permissions: serializeGrants(name === "admin" ? ADMIN_GRANTS : MEMBER_GRANTS) } });
    ids[name] = (await prisma.user.create({
      data: { name: `${name}-${run}`, email: `${name}-${run}@progress.invalid`, passwordHash: "x", roleId: role.id, telegramChatId: `${name}-${run}`, notifyTelegram: true },
    })).id;
    await prisma.session.create({ data: { id: `${name}-${run}`, userId: ids[name], expiresAt: new Date(Date.now() + 600_000) } });
  }
  team = (await prisma.team.create({ data: { name: `progress-${run}`, identifier: `P${run}`.toUpperCase(), members: { create: people.map((p) => ({ userId: ids[p] })) } } })).id;
  project = await newProject();
  signIn("admin");
  process.env.TELEGRAM_BOT_TOKEN = "test-token";
  globalThis.fetch = async (_url, init) => {
    sent.push(JSON.parse(String(init!.body)).text);
    return new Response("{}");
  };
});

after(async () => {
  delete process.env.TELEGRAM_BOT_TOKEN;
  await prisma.team.deleteMany({ where: ours });
  await prisma.issueStatusPreset.deleteMany({ where: ours });
  await prisma.user.deleteMany({ where: ours });
  await prisma.workspaceRole.deleteMany({ where: ours });
  await prisma.$disconnect();
});

const flow = (...progress: (number | null)[]): IssueStatusDef[] => [
  { id: "t", name: "Todo", color: "", category: "planned", position: 0, isDefault: true, progress: 70 },
  ...progress.map((p, i) => ({ id: `${i}`, name: `S${i + 1}`, color: "", category: "started" as const, position: i + 1, isDefault: false, progress: p })),
  { id: "d", name: "Done", color: "", category: "completed", position: 98, isDefault: false, progress: 10 },
  { id: "c", name: "Dropped", color: "", category: "canceled", position: 99, isDefault: false, progress: null },
];
const percents = (...progress: (number | null)[]) => {
  const shares = issueShares(flow(...progress));
  return progress.map((_, i) => Math.round(shares.get(`S${i + 1}`)! * 100));
};

test("automatic percentages make room for a high one and ignore a low one", () => {
  assert.deepEqual(percents(null), [50]);
  assert.deepEqual(percents(null, null, null), [25, 50, 75], "as before when nothing is set");
  assert.deepEqual(percents(null, 80, null), [40, 80, 90]);
  assert.deepEqual(percents(null, null, null, 10), [25, 50, 75, 10], "a Blocked column at the end doesn't drag the others down");
  assert.deepEqual(percents(0, null, 90), [0, 45, 90]);
  assert.deepEqual(percents(60, null, null, 90), [60, 70, 80, 90]);
  assert.deepEqual(percents(10, 20, 30), [10, 20, 30]);
  const shares = issueShares(flow(null));
  assert.deepEqual([shares.get("Todo"), shares.get("Done")], [0, 1], "the ends are fixed");
});

test("an issue goes by its own percentage, then its subtasks, then its status", () => {
  const statusOf = statusLookup(flow(null));
  const at = (status: string, progress: number | null, ...subtasks: [string, number | null][]) =>
    issueStanding({ status, progress }, statusOf, subtasks.map(([status, progress]) => ({ status, progress }))).share.toFixed(2);
  assert.equal(at("S1", null), "0.50");
  assert.equal(at("S1", 80, ["Done", null]), "0.80");
  assert.equal(at("S1", 0), "0.00");
  assert.equal(at("S1", null, ["Done", null], ["Todo", null], ["S1", 20], ["Dropped", null]), "0.40", "cancelled subtasks don't count");
  assert.equal(at("S1", null, ["Dropped", null]), "0.50");
  assert.equal(at("S1", null, ["Done", null]), "0.99", "not finished until it is closed");
  assert.deepEqual([at("Todo", 80, ["Done", null]), at("Done", 20), at("Gone", 50)], ["0.00", "1.00", "0.00"]);
});

test("a project's progress is the average of its issues, without cancelled ones", () => {
  const statusOf = statusLookup(flow(null));
  const all = [["Done", null], ["S1", null], ["S1", 80], ["Todo", null], ["Dropped", null]] as [string, number | null][];
  const progress = progressOf(all.map(([status, progress]) => issueStanding({ status, progress }, statusOf)));
  assert.deepEqual([progress.total, progress.done, progress.started, progress.cancelled, percentDone(progress)], [4, 1, 2, 1, 58]);
  assert.equal(percentDone(progressOf([issueStanding({ status: "Dropped", progress: null }, statusOf)])), 0);
});

test("an issue keeps its percentage between statuses in progress, and loses it otherwise", async () => {
  const id = await create("Doing");
  assert.deepEqual(await shown(id), [25, null]);
  await issues.updateIssue(id, { progress: 80 });
  assert.deepEqual(await shown(id), [80, 80]);
  await issues.updateIssue(id, { status: "Review" });
  assert.deepEqual(await shown(id), [80, 80]);
  await issues.updateIssue(id, { status: "Done" });
  assert.deepEqual(await shown(id), [100, null]);
  await issues.updateIssue(id, { status: "Doing" });
  assert.deepEqual(await shown(id), [25, null], "reopening starts from the status again");
  await issues.updateIssue(id, { progress: 0 });
  assert.deepEqual(await shown(id), [0, 0]);
  await issues.updateIssue(id, { progress: null });
  assert.deepEqual(await shown(id), [25, null]);
  const history = await prisma.issueActivity.findMany({ where: { issueId: id, field: "progress" }, orderBy: { createdAt: "asc" } });
  assert.deepEqual(history.map((h) => [h.fromValue, h.toValue]), [[null, "80"], [null, "0"], ["0", null]]);
});

test("a percentage must be possible, on an issue in progress", async () => {
  const [waiting, doing] = [await create("Todo"), await create("Doing")];
  await assert.rejects(issues.updateIssue(waiting, { progress: 10 }), /in progress/);
  for (const progress of [-1, 100, 1.5, "50", NaN]) await assert.rejects(issues.updateIssue(doing, { progress } as never), /0 to 99/);
  // Both at once, going by the new status.
  await issues.updateIssue(waiting, { status: "Doing", progress: 10 });
  assert.deepEqual(await shown(waiting), [10, 10]);
  await assert.rejects(issues.updateIssue(waiting, { status: "Done", progress: 20 }), /in progress/);
});

test("progress is told in the Inbox but not in chat", async () => {
  const id = await create("Doing", { assigneeIds: [ids.member] });
  sent = [];
  await issues.updateIssue(id, { progress: 60 });
  await issues.updateIssues([id], { progress: 70 });
  assert.deepEqual(sent, []);
  const told = await prisma.notification.findMany({ where: { userId: ids.member, issueId: id, text: "updated" }, orderBy: { createdAt: "asc" } });
  assert.deepEqual(told.map((n) => n.body), ["Progress: Automatic → 60%", "Progress: 60% → 70%"]);
  await issues.updateIssue(id, { progress: 75, priority: "High" });
  assert.ok(sent.length > 0 && sent.every((text) => text.includes("Priority")), "with something else it is");
});

test("several issues at once: those not in progress are named", async () => {
  const [a, b, c] = [await create("Doing"), await create("Todo"), await create("Review")];
  await issues.updateIssue(c, { progress: 30 });
  const result = await issues.updateIssues([a, b, c], { progress: 30 });
  assert.deepEqual([result.changed, result.unchanged, result.failed.map((f) => f.id)], [[a], [c], [b]]);
});

test("the dashboard, the report and cycles agree", async () => {
  const id = await newProject();
  const cycle = await prisma.cycle.create({ data: { teamId: team, number: 1, startDate: new Date(), targetDate: new Date() } });
  const parent = await create("Doing", { cycleId: cycle.id }, id);
  await create("Done", { parentId: parent, cycleId: cycle.id }, id);
  const part = await create("Doing", { parentId: parent, cycleId: cycle.id }, id);
  await issues.updateIssue(part, { progress: 40 });
  const dropped = await create("Dropped", { cycleId: cycle.id }, id);
  assert.deepEqual(await shown(parent, id), [70, null]);
  // (70 + 100 + 40) / 3
  // Sees only this team, so the Dashboard's list of ten has room for it.
  const viewer = (await user("member")) as never;
  const card = (await getDashboard(viewer)).projects.find((p) => p.id === id)!;
  assert.deepEqual([card.total, card.cancelled, percentDone(card)], [3, 1, 70]);
  assert.equal((await getProjectsStatusReport(viewer)).find((p) => p.id === id)!.progressPct, 70);
  assert.equal((await getTeamCycles(team, viewer))[0].progressPct, 70);
  assert.deepEqual([...(await getIssueScope(viewer, { show: "cancelled", project: id }))!.ids], [dropped]);
});

test("a status's percentage is set for one project, by those who may", async () => {
  const other = await newProject();
  await presets.setIssueStatusProgress(project, await statusId("Testing"), 40);
  const testing = await create("Testing");
  assert.deepEqual(await shown(testing), [40, null]);
  assert.deepEqual(await shown(await create("Testing", {}, other), other), [75, null]);
  await assert.rejects(presets.setIssueStatusProgress(project, await statusId("Done"), 40), /in progress/);
  await assert.rejects(presets.setIssueStatusProgress(project, await statusId("Testing"), 100), /0 to 99/);
  await assert.rejects(presets.setIssueStatusProgress(project, await statusId("Testing", other), 5), /not found/);
  signIn("member");
  await assert.rejects(presets.setIssueStatusProgress(project, await statusId("Testing"), 5));
  signIn("admin");
  await presets.setIssueStatusProgress(project, await statusId("Testing"), null);
  assert.deepEqual(await shown(testing), [75, null]);
});

test("a preset's percentage goes to new projects only", async () => {
  const { id } = await presets.createIssueStatusPreset({ name: `Waiting ${run}`, color: "#112233", category: "started", progress: 15 });
  const todo = (await getIssueStatusPresets()).find((p) => p.category === "planned")!;
  const input = { teamId: team, leadId: ids.admin, memberIds: [], priority: "Medium", isDraft: false, milestones: [], issueStatusPresetIds: [todo.id, id] };
  const progress = async (projectId: string) => (await prisma.issueStatus.findFirstOrThrow({ where: { projectId, presetId: id } })).progress;

  const first = (await projects.createProject({ ...input, name: `first-${run}` })).id;
  const own = (await projects.createProject({ ...input, name: `own-${run}`, issueStatusProgress: { [id]: 60, [todo.id]: 20 } })).id;
  const automatic = (await projects.createProject({ ...input, name: `auto-${run}`, issueStatusProgress: { [id]: null } })).id;
  assert.deepEqual([await progress(first), await progress(own), await progress(automatic)], [15, 60, null]);
  assert.equal((await prisma.issueStatus.findFirstOrThrow({ where: { projectId: own, presetId: todo.id } })).progress, null, "not started stays at 0%");
  await assert.rejects(projects.createProject({ ...input, name: `bad-${run}`, issueStatusProgress: { [id]: 100 } }), /0 to 99/);

  await presets.updateIssueStatusPreset(id, { name: `Paused ${run}`, color: "#445566", category: "started", progress: 35 });
  assert.equal(await progress(first), 15);
  assert.equal((await presets.addIssueStatusPresetToProject(project, id)).progress, 35);
  await presets.updateIssueStatusPreset(id, { name: `Paused ${run}`, color: "#445566", category: "planned", progress: 35 });
  assert.equal((await prisma.issueStatusPreset.findUniqueOrThrow({ where: { id } })).progress, null);
});
