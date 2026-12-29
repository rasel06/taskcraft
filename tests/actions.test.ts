import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { after, before, beforeEach, test } from "node:test";
import { ADMIN_GRANTS, MEMBER_GRANTS, serializeGrants, type Grants } from "@/lib/grants";
import { removesLastAccessManager } from "@/lib/access-managers";
import { getProjectIssues, getVisibleTeams } from "@/lib/data";
import { prisma } from "@/lib/prisma";
import { uploadExists } from "@/lib/private-uploads";
import * as commentsActions from "@/actions/comments";
import * as issuesActions from "@/actions/issues";
import * as membersActions from "@/actions/members";
import * as projectsActions from "@/actions/projects";
import * as rolesActions from "@/actions/roles";
import * as teamsActions from "@/actions/teams";
import * as trashActions from "@/actions/trash";
import { unwrap } from "./unwrap";

const comments = unwrap(commentsActions);
const issues = unwrap(issuesActions);
const members = unwrap(membersActions);
const projects = unwrap(projectsActions);
const roles = unwrap(rolesActions);
const teams = unwrap(teamsActions);
const trash = unwrap(trashActions);

const run = randomUUID().slice(0, 8);
const roleIds: string[] = [];
const userIds: string[] = [];
let ids: Record<"creator" | "lead" | "member" | "outsider" | "powerless", string>;
let memberRoleId = "";
let teamId = "";
let projectId = "";

async function role(name: string, grants: Grants) {
  const { id } = await prisma.workspaceRole.create({ data: { name: `${name}-${run}`, permissions: serializeGrants(grants) } });
  roleIds.push(id);
  return id;
}

async function person(name: string, roleId: string) {
  const { id } = await prisma.user.create({ data: { name, email: `${name}-${run}@act.invalid`, passwordHash: "x", roleId } });
  userIds.push(id);
  await prisma.session.create({ data: { id, userId: id, expiresAt: new Date(Date.now() + 600_000) } });
  return id;
}

const signIn = (id: string | null) => Object.assign(globalThis, { testSession: id });
const DENIED = /don't have (permission|access)|can edit this issue/;

before(async () => {
  memberRoleId = await role("member", MEMBER_GRANTS);
  const none = await role("none", {});
  ids = {
    creator: await person("creator", memberRoleId),
    lead: await person("lead", memberRoleId),
    member: await person("member", memberRoleId),
    outsider: await person("outsider", memberRoleId),
    powerless: await person("powerless", none),
  };
  const inTeam = [ids.creator, ids.lead, ids.member, ids.powerless];
  const team = await prisma.team.create({ data: { name: run, identifier: `A${run}`, members: { create: inTeam.map((userId) => ({ userId })) } } });
  teamId = team.id;
});

beforeEach(async () => {
  const project = await prisma.project.create({ data: { name: randomUUID(), teamId, leadId: ids.lead, creatorId: ids.creator } });
  projectId = project.id;
});

after(async () => {
  await prisma.team.deleteMany({ where: { id: teamId } });
  await prisma.auditEvent.deleteMany({ where: { actorId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.workspaceRole.deleteMany({ where: { id: { in: roleIds } } });
  await prisma.$disconnect();
});

// These have no problems to report, so they aren't wrapped in reportErrors().
const PLAIN = ["logout", "markIssueViewed"];

async function problem(action: (...args: unknown[]) => Promise<unknown>, args: unknown[]) {
  const result = (await action(...args)) as { ok: boolean; error?: string };
  assert.equal(result.ok, false);
  return result.error!;
}

test("the browser calls every action through callAction(), so no problem goes unnoticed", () => {
  const src = new URL("../src/", import.meta.url);
  let calls = 0;
  for (const file of readdirSync(src, { recursive: true, encoding: "utf8" })) {
    if (!/^(components|app|hooks)\/.*\.tsx?$/.test(file)) continue;
    const code = readFileSync(new URL(file.replaceAll("[", "%5B").replaceAll("]", "%5D"), src), "utf8");
    for (const [, imported] of code.matchAll(/import \{([^}]*)\} from "@\/actions\//g)) {
      for (const name of imported.split(",").map((n) => n.trim()).filter((n) => n && !n.startsWith("type ") && !PLAIN.includes(n))) {
        const uses = code.replace(/import \{[^}]*\} from "[^"]*";/g, "").replace(new RegExp(`typeof ${name}\\b`, "g"), "");
        const total = uses.match(new RegExp(`\\b${name}\\b`, "g"))?.length ?? 0;
        const wrapped = uses.match(new RegExp(`callAction\\(\\s*${name}\\(`, "g"))?.length ?? 0;
        assert.equal(wrapped, total, `${name} in ${file}`);
        calls += wrapped;
      }
    }
  }
  assert.ok(calls > 40, `only found ${calls} calls`);
});

test("every server action refuses signed-out users and roles without grants", async () => {
  const issue = await prisma.issue.create({ data: { id: `A-${run}`, number: 1, title: "x", projectId, creatorId: ids.powerless } });
  const comment = await prisma.issueComment.create({ data: { issueId: issue.id, userId: ids.powerless, body: "x" } });
  const milestone = await prisma.milestone.create({ data: { projectId, name: "x" } });
  const cycle = await prisma.cycle.create({ data: { teamId, number: 1, startDate: new Date(0), targetDate: new Date(1) } });
  const status = { name: "x", color: "#000000", category: "planned" };
  const details = { name: "x", email: "x@x.invalid", bankId: "x", fileNumber: "x", mobile: "x", password: "password1", roleId: null };
  const dates = { startDate: "2027-01-01", targetDate: "2027-02-01" };

  // Arguments that would otherwise pass validation, for every guarded action.
  const guarded: Record<string, unknown[]> = {
    addMilestone: [projectId, { name: "x" }], updateMilestone: [milestone.id, { name: "x" }], deleteMilestone: [milestone.id],
    createCycle: [{ teamId, ...dates }], updateCycle: [cycle.id, dates], deleteCycle: [cycle.id],
    createProject: [{ name: "x", teamId, leadId: ids.lead, memberIds: [], priority: "High", isDraft: true, milestones: [] }],
    updateProject: [projectId, { status: "Active" }], updateProjectStatus: [projectId, "Active"], publishProject: [projectId], deleteProject: [projectId],
    addProjectMember: [projectId, ids.member], removeProjectMember: [projectId, ids.member],
    createTeam: [{ name: "x", identifier: "XX", timezone: "x", icon: "x", color: "x" }],
    updateTeam: [teamId, { name: "x" }], addTeamMember: [teamId, ids.outsider], removeTeamMember: [teamId, ids.member],
    createIssue: [{ title: "x", projectId, status: "", priority: "High" }], updateIssue: [issue.id, { title: "y" }], updateIssues: [[issue.id], { priority: "High" }], getBulkAssignees: [[issue.id]], deleteIssue: [issue.id],
    uploadIssueAttachment: [projectId, new FormData()], getIssueTimeline: [issue.id],
    uploadCommentAttachment: [issue.id, new FormData()], addComment: [issue.id, "x"], updateComment: [comment.id, "y"], deleteComment: [comment.id],
    listMembers: [], createMember: [details], updateMember: [ids.member, details], resetMemberPassword: [ids.member, "password1"], unlockMember: [ids.member], deleteMember: [ids.member],
    createRole: [{ name: "x", permissions: {} }], updateRole: [memberRoleId, { name: "x" }], deleteRole: [memberRoleId],
    createStatus: ["project", status], updateStatus: ["project", "x", status], setDefaultStatus: ["project", "x"],
    reorderStatuses: ["project", []], deleteStatus: ["issue", "x", null, projectId],
    createIssueStatusPreset: [status], updateIssueStatusPreset: ["x", status], deleteIssueStatusPreset: ["x"],
    reorderIssueStatusPresets: [[]], setIssueStatusPresetPreselected: ["x", true], setIssueStatusProgress: [projectId, "x", 50], addIssueStatusPresetToProject: [projectId, "x"],
    createLabel: [{ name: "x", color: "#112233" }], updateLabel: ["x", { name: "x", color: "#112233" }], deleteLabel: ["x"],
    createTemplate: [{ name: "x", priority: "High", labels: [] }], updateTemplate: ["x", { name: "x", priority: "High", labels: [] }], deleteTemplate: ["x"],
    setResponseLimit: ["Urgent", 24],
    restoreIssue: ["x"], purgeIssue: ["x"],
  };
  // These only ever touch the signed-in user's own account.
  const ownAccount = [
    "logout", "updateProfile", "changeOwnPassword", "markIssueViewed", "generateTelegramLinkCode", "disconnectTelegramAccount",
    "setTelegramNotifications", "sendSlackTestMessage", "setSlackUserId", "setSlackNotifications",
    "setNotificationRead", "markAllNotificationsRead", "setNotificationPreference",
    "saveFilter", "deleteFilter",
  ];

  const found: Record<string, (...args: unknown[]) => Promise<unknown>> = {};
  for (const file of readdirSync(new URL("../src/actions/", import.meta.url))) {
    Object.assign(found, await import(new URL(`../src/actions/${file}`, import.meta.url).href));
  }
  assert.deepEqual(Object.keys(found).sort(), [...Object.keys(guarded), ...ownAccount].sort(), "list new server actions here");

  for (const [name, args] of Object.entries(guarded)) {
    // Returned rather than thrown: Next.js hides thrown messages from the browser in production.
    signIn(ids.powerless);
    assert.match(await problem(found[name], args), DENIED, `${name} without grants`);
    signIn(null);
    assert.match(await problem(found[name], args), /don't have permission|Not signed in/, `${name} signed out`);
  }
  for (const name of ownAccount.filter((n) => !PLAIN.includes(n))) {
    assert.match(await problem(found[name], ["x", {}]), /Not signed in/, `${name} signed out`);
  }
});

test("creator and lead can edit a project; other team members can't", async () => {
  for (const who of ["creator", "lead"] as const) {
    signIn(ids[who]);
    assert.equal((await projects.updateProject(projectId, { description: who })).description, who);
  }
  for (const who of ["member", "outsider"] as const) {
    signIn(ids[who]);
    await assert.rejects(projects.updateProject(projectId, { description: "no" }), DENIED, who);
  }
});

test("only the creator can delete a project, unless the lead's role allows it", async () => {
  for (const who of ["lead", "member", "outsider"] as const) {
    signIn(ids[who]);
    await assert.rejects(projects.deleteProject(projectId), DENIED, who);
  }

  const mayDelete = await role("deleter", { ...MEMBER_GRANTS, "project.delete": "member" });
  await prisma.user.update({ where: { id: ids.lead }, data: { roleId: mayDelete } });
  signIn(ids.lead);
  await projects.deleteProject(projectId);
  await prisma.user.update({ where: { id: ids.lead }, data: { roleId: memberRoleId } });

  const second = await prisma.project.create({ data: { name: randomUUID(), teamId, leadId: ids.lead, creatorId: ids.creator } });
  signIn(ids.creator);
  await projects.deleteProject(second.id);
  assert.equal(await prisma.project.count({ where: { id: { in: [projectId, second.id] } } }), 0);
});

test("issues only link to people, milestones and cycles they belong with", async () => {
  await prisma.issueStatus.create({ data: { projectId, name: "Todo", isDefault: true } });
  const other = await prisma.project.create({ data: { name: randomUUID(), teamId, leadId: ids.lead } });
  const foreign = await prisma.milestone.create({ data: { projectId: other.id, name: "x" } });
  const input = { title: "x", status: "", priority: "High", projectId };
  signIn(ids.member);
  await assert.rejects(issues.createIssue({ ...input, assigneeIds: [ids.outsider] }), /outsider to the project's team/);
  await assert.rejects(issues.createIssue({ ...input, milestoneId: foreign.id }), /another project/);
  const issue = await issues.createIssue({ ...input, assigneeIds: [ids.lead] });
  await assert.rejects(issues.updateIssue(issue.id, { assigneeIds: [ids.lead, ids.outsider] }), /outsider to the project's team/);
  await assert.rejects(issues.updateIssue(issue.id, { milestoneId: foreign.id }), /another project/);
});

test("a team member can't add people, and a new lead needs that right too", async () => {
  signIn(ids.member);
  await assert.rejects(teams.addTeamMember(teamId, ids.outsider), DENIED);
  const editor = await role("editor", { ...MEMBER_GRANTS, "team.update": "member" });
  const user = await person("editor", editor);
  await prisma.teamMember.create({ data: { teamId, userId: user } });
  signIn(user);
  await teams.updateTeam(teamId, { name: `${run}-renamed` });
  await assert.rejects(teams.updateTeam(teamId, { leadId: ids.outsider }), DENIED);
});

test("nobody edits a role beyond their own access, and cleaned grants are what gets saved", async () => {
  const hr: Grants = { ...MEMBER_GRANTS, "member.read": "all", "member.update": "all", "role.read": "all", "role.create": "all", "role.update": "all" };
  const hrUser = await person("hr", await role("hr", hr));
  const adminRole = await role("admin", ADMIN_GRANTS);
  const saved = async (id: string) => (await prisma.workspaceRole.findUniqueOrThrow({ where: { id } })).permissions;
  signIn(hrUser);

  // Unknown actions and scopes are dropped, missing reads are added, and older keys stay for rollback.
  const custom = await role("custom", MEMBER_GRANTS);
  await prisma.workspaceRole.update({ where: { id: custom }, data: { permissions: `manage_teams,${serializeGrants(MEMBER_GRANTS)}` } });
  await roles.updateRole(custom, { name: `renamed-${run}` });
  assert.equal(await saved(custom), `manage_teams,${serializeGrants(MEMBER_GRANTS)}`);
  await roles.updateRole(custom, { permissions: { "issue.update": "own", "comment.update": "all", "project.fly": "all" } as Grants });
  assert.equal(await saved(custom), "manage_teams,project.read:own,issue.update:own");

  await assert.rejects(roles.updateRole(custom, { permissions: { "issue.delete": "own" } }), /more permissions than your own/);
  // The read this needs is wider than their own, even though the action isn't granted wider.
  await assert.rejects(roles.createRole({ name: `wide-${run}`, permissions: { "project.read": "all" } }), /more permissions than your own/);
  await assert.rejects(roles.updateRole(adminRole, { permissions: {} }), /more permissions than your own/);
  const details = { name: "hr", email: `hr-${run}@act.invalid`, bankId: run, fileNumber: run, mobile: run };
  await assert.rejects(members.updateMember(hrUser, { ...details, roleId: adminRole }), /more permissions than your own/);
});

test("the built-in Admin role can't be changed, even by an admin", async () => {
  const adminRole = await role("boss", ADMIN_GRANTS);
  const boss = await person("boss", adminRole);
  signIn(boss);
  const existing = await prisma.workspaceRole.findUnique({ where: { name: "Admin" } });
  const builtIn = existing ?? (await prisma.workspaceRole.create({ data: { name: "Admin", isSystem: true, permissions: serializeGrants(ADMIN_GRANTS) } }));
  if (!existing) roleIds.push(builtIn.id);
  await assert.rejects(roles.updateRole(builtIn.id, { permissions: {} }), /can't be changed/);
  await assert.rejects(roles.updateRole(builtIn.id, { name: "x" }), /can't be changed/);
});

test("flags sent to the browser match what the server allows", async () => {
  await prisma.issue.create({ data: { id: `F-${run}`, number: 99, title: "x", projectId, creatorId: ids.creator } });
  const expected = { creator: true, lead: true, member: false, powerless: false };
  for (const [who, canEdit] of Object.entries(expected)) {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: ids[who as keyof typeof expected] }, include: { role: true } });
    assert.deepEqual((await getProjectIssues(projectId, user)).map((i) => i.canEdit), [canEdit], who);
    const team = (await getVisibleTeams(user)).find((t) => t.id === teamId);
    if (who === "powerless") assert.equal(team, undefined);
    else {
      assert.equal(team?.canCreateProject, false);
      assert.equal(team?.projects.find((p) => p.id === projectId)?.canCreateIssue, true);
    }
  }
});

test("the last person who can manage members and roles keeps that access", () => {
  const manager = { id: "admin", permissions: serializeGrants(ADMIN_GRANTS) };
  const member = { id: "member", permissions: serializeGrants(MEMBER_GRANTS) };
  const a = { id: "a", role: manager };
  const b = { id: "b", role: manager };
  const c = { id: "c", role: member };
  const lower = member.permissions;
  assert.ok(removesLastAccessManager([a, c], { userId: "a", permissions: lower }));
  assert.ok(removesLastAccessManager([a, c], { userId: "a", permissions: null }));
  assert.ok(!removesLastAccessManager([a, b, c], { userId: "a", permissions: lower }));
  assert.ok(!removesLastAccessManager([a, c], { userId: "a", permissions: manager.permissions }));
  assert.ok(!removesLastAccessManager([a, c], { userId: "c", permissions: null }));
  // Everyone on a role changes together.
  assert.ok(removesLastAccessManager([a, b, c], { roleId: "admin", permissions: lower }));
  assert.ok(!removesLastAccessManager([a, { id: "b", role: { ...manager, id: "other" } }], { roleId: "admin", permissions: lower }));
  assert.ok(!removesLastAccessManager([a, c], { roleId: "member", permissions: "" }));
});

test("deleting an issue or a comment removes every file that went with it", async () => {
  await prisma.issueStatus.create({ data: { projectId, name: "Todo", isDefault: true } });
  const cleaner = await person("cleaner", await role("cleaner", ADMIN_GRANTS));
  signIn(cleaner);
  const form = () => {
    const data = new FormData();
    data.set("file", new File(["%PDF-1.4"], "a.pdf", { type: "application/pdf" }));
    return data;
  };
  const existing = async (files: { url: string }[]) => (await Promise.all(files.map((f) => uploadExists(f.url)))).filter(Boolean).length;

  const own = await issues.uploadIssueAttachment(projectId, form());
  const issue = await issues.createIssue({ title: "x", status: "", priority: "High", projectId, attachments: [own] });
  // A thread with a file on the comment and one on its reply.
  const thread = async () => {
    const [first, second] = [await comments.uploadCommentAttachment(issue.id, form()), await comments.uploadCommentAttachment(issue.id, form())];
    const comment = await comments.addComment(issue.id, "x", null, [first]);
    await comments.addComment(issue.id, "x", comment.id, [second]);
    return { id: comment.id, files: [first, second] };
  };
  const [deleted, kept] = [await thread(), await thread()];
  const rest = [own, ...kept.files];
  assert.equal(await existing([...deleted.files, ...rest]), 5);

  await comments.deleteComment(deleted.id);
  assert.equal(await existing(deleted.files), 0);
  assert.equal(await existing(rest), 3, "other files stay");

  await issues.deleteIssue(issue.id);
  assert.equal(await existing(rest), 3, "the trash keeps files");
  // Nobody can take over a file that is in the trash.
  await assert.rejects(issues.createIssue({ title: "x", status: "", priority: "High", projectId, attachments: [own] }), /already in use/);
  await trash.purgeIssue(issue.id);
  assert.equal(await existing(rest), 0);

  const last = await issues.uploadIssueAttachment(projectId, form());
  await issues.deleteIssue((await issues.createIssue({ title: "x", status: "", priority: "High", projectId, attachments: [last] })).id);
  await projects.deleteProject(projectId);
  assert.equal(await existing([last]), 0, "deleting a project empties its part of the trash");
});

test("an issue can be renamed, but not left without a title", async () => {
  await prisma.issueStatus.create({ data: { projectId, name: "Todo", isDefault: true } });
  signIn(ids.lead);
  const { id } = await issues.createIssue({ title: "Old name", status: "", priority: "High", projectId });
  await issues.updateIssue(id, { title: "  New name " });
  await assert.rejects(issues.updateIssue(id, { title: "   " }), /title is required/);
  signIn(ids.member);
  await assert.rejects(issues.updateIssue(id, { title: "Not mine" }), DENIED);
  assert.equal((await prisma.issue.findUniqueOrThrow({ where: { id } })).title, "New name");
  const [change] = await prisma.issueActivity.findMany({ where: { issueId: id, field: "title" } });
  assert.deepEqual([change.fromValue, change.toValue], ["Old name", "New name"]);
});
