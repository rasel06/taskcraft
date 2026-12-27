// Calls the real Server Actions as every role and every kind of person, and
// compares the outcome with the table below. The table is written out by hand
// on purpose: it states what was agreed, not what src/lib/grants.ts says.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { PRESETS, serializeGrants } from "@/lib/grants";
import { getProjectStatuses, getIssueStatusPresets } from "@/lib/data";
import { prisma } from "@/lib/prisma";
import * as commentsActions from "@/actions/comments";
import * as cyclesActions from "@/actions/cycles";
import * as presetsActions from "@/actions/issue-status-presets";
import * as issueOptionsActions from "@/actions/issue-options";
import * as issuesActions from "@/actions/issues";
import * as membersActions from "@/actions/members";
import * as milestonesActions from "@/actions/milestones";
import * as projectsActions from "@/actions/projects";
import * as rolesActions from "@/actions/roles";
import * as statusesActions from "@/actions/statuses";
import * as teamsActions from "@/actions/teams";
import * as trashActions from "@/actions/trash";
import { moveToTrash } from "@/lib/trash";
import { unwrap } from "./unwrap";

const comments = unwrap(commentsActions);
const cycles = unwrap(cyclesActions);
const presets = unwrap(presetsActions);
const issueOptions = unwrap(issueOptionsActions);
const issues = unwrap(issuesActions);
const members = unwrap(membersActions);
const milestones = unwrap(milestonesActions);
const projects = unwrap(projectsActions);
const roles = unwrap(rolesActions);
const statuses = unwrap(statusesActions);
const teams = unwrap(teamsActions);
const trash = unwrap(trashActions);

const run = randomUUID().slice(0, 8);

// Everyone but the outsider is in the team. C created the project, L leads it,
// T leads the team, A wrote the issue and its comment, M is only a team member.
const people = { C: "creator", L: "project lead", T: "team lead", M: "team member", A: "author", O: "outsider" } as const;
type Letter = keyof typeof people;
const ids = {} as Record<Letter | "target", string>;

const NOBODY = "";
const TEAM = "CLTMA";
const ANYONE = "CLTMAO";
// Who may, for the Viewer, Member, Manager and Admin presets. No role: nobody, ever.
type Row = [viewer: string, member: string, manager: string, admin: string];
const READ: Row = [TEAM, TEAM, TEAM, ANYONE];
const TAKE_PART: Row = [NOBODY, TEAM, TEAM, ANYONE];
const MANAGE: Row = [NOBODY, NOBODY, TEAM, ANYONE];
const PROJECT_UPDATE: Row = [NOBODY, "CL", TEAM, ANYONE];
const TEAM_UPDATE: Row = [NOBODY, "T", TEAM, ANYONE];
const ADMIN_ONLY: Row = [NOBODY, NOBODY, NOBODY, ANYONE];

type World = Awaited<ReturnType<typeof build>>;
const status = (name: string) => ({ name: `${name}${randomUUID().slice(0, 8)}`, color: "#112233", category: "planned" as const });
const person = () => {
  const tag = `${run}-${randomUUID().slice(0, 8)}`;
  return { name: tag, email: `${tag}@mx.invalid`, bankId: tag, fileNumber: tag, mobile: tag, roleId: null };
};
function upload() {
  const form = new FormData();
  form.set("file", new File(["%PDF-1.4"], "a.pdf", { type: "application/pdf" }));
  return form;
}

const TEMPLATE = { title: "", description: "", priority: "High", labels: [] };

const cases: Record<string, [Row, (w: World) => Promise<unknown>]> = {
  "open an issue's history": [READ, (w) => issues.getIssueTimeline(w.issue)],

  "create a project": [MANAGE, (w) =>
    projects.createProject({ name: randomUUID(), teamId: w.team, leadId: ids.L, memberIds: [], priority: "High", isDraft: true, milestones: [] })],
  "edit a project": [PROJECT_UPDATE, (w) => projects.updateProject(w.project, { description: "new" })],
  "move a project to another status": [PROJECT_UPDATE, (w) => projects.updateProjectStatus(w.project, w.otherProjectStatus)],
  "change a project's lead": [PROJECT_UPDATE, (w) => projects.updateProject(w.project, { leadId: ids.target })],
  "add a project member": [PROJECT_UPDATE, (w) => projects.addProjectMember(w.project, ids.M)],
  "remove a project member": [PROJECT_UPDATE, (w) => projects.removeProjectMember(w.project, ids.target)],
  // A draft is closed to the rest of the team, whatever their role may do in it.
  "publish a draft": [[NOBODY, "CL", "CL", ANYONE], (w) => projects.publishProject(w.draft)],
  // Only the creator deletes, whoever leads the project, unless the role says otherwise.
  "delete a project": [[NOBODY, "C", "C", ANYONE], (w) => projects.deleteProject(w.project)],

  "add a milestone": [TAKE_PART, (w) => milestones.addMilestone(w.project, { name: "new" })],
  "edit a milestone": [TAKE_PART, (w) => milestones.updateMilestone(w.milestone, { name: "new" })],
  "delete a milestone": [MANAGE, (w) => milestones.deleteMilestone(w.milestone)],

  "create an issue": [TAKE_PART, (w) => issues.createIssue({ title: "new", projectId: w.project, status: "", priority: "High" })],
  "add a subtask": [TAKE_PART, (w) => issues.createIssue({ title: "new", projectId: w.project, status: "", priority: "High", parentId: w.issue })],
  "upload to an issue": [TAKE_PART, (w) => issues.uploadIssueAttachment(w.project, upload())],
  "edit an issue": [[NOBODY, "LTA", TEAM, ANYONE], (w) => issues.updateIssue(w.issue, { title: "new" })],
  "set what blocks an issue": [[NOBODY, "LTA", TEAM, ANYONE], (w) => issues.updateIssue(w.issue, { addBlockerId: w.discussed })],
  "edit an issue others discuss": [[NOBODY, "LT", TEAM, ANYONE], (w) => issues.updateIssue(w.discussed, { title: "new" })],
  "edit issues in bulk": [[NOBODY, "LTA", TEAM, ANYONE], (w) => issues.updateIssues([w.issue], { priority: "High" })],
  "edit issues others discuss in bulk": [[NOBODY, "LT", TEAM, ANYONE], (w) => issues.updateIssues([w.discussed], { priority: "High" })],
  "list who can be assigned in bulk": [READ, (w) => issues.getBulkAssignees([w.issue])],
  "plan an issue into a cycle": [TAKE_PART, (w) => issues.updateIssue(w.issue, { cycleId: w.cycle })],
  "delete an issue": [MANAGE, (w) => issues.deleteIssue(w.issue)],
  "restore an issue": [MANAGE, (w) => trash.restoreIssue(w.trashed)],
  "delete an issue for good": [MANAGE, (w) => trash.purgeIssue(w.trashed)],

  "comment": [TAKE_PART, (w) => comments.addComment(w.issue, "new")],
  "upload to a comment": [TAKE_PART, (w) => comments.uploadCommentAttachment(w.issue, upload())],
  // Nobody rewrites someone else's words, not even an Admin.
  "edit a comment": [[NOBODY, "A", "A", "A"], (w) => comments.updateComment(w.comment, "new")],
  "delete a comment": [[NOBODY, "A", TEAM, ANYONE], (w) => comments.deleteComment(w.comment)],

  "create a team": [ADMIN_ONLY, () =>
    teams.createTeam({ name: run, identifier: freeIdentifier(), timezone: "UTC", icon: "x", color: "x" })],
  "edit a team": [TEAM_UPDATE, (w) => teams.updateTeam(w.team, { name: "new" })],
  "change a team's lead": [TEAM_UPDATE, (w) => teams.updateTeam(w.team, { leadId: ids.target })],
  "add a team member": [TEAM_UPDATE, (w) => teams.addTeamMember(w.team, ids.O)],
  "remove a team member": [TEAM_UPDATE, (w) => teams.removeTeamMember(w.team, ids.target)],

  "create a cycle": [TAKE_PART, (w) => cycles.createCycle({ teamId: w.team, startDate: "2027-01-01", targetDate: "2027-02-01" })],
  "edit a cycle": [TAKE_PART, (w) => cycles.updateCycle(w.cycle, { startDate: "2027-01-01", targetDate: "2027-02-01" })],
  "delete a cycle": [MANAGE, (w) => cycles.deleteCycle(w.cycle)],

  "list members": [ADMIN_ONLY, () => members.listMembers()],
  "create a member": [ADMIN_ONLY, () => members.createMember({ ...person(), password: "password1" })],
  "edit a member": [ADMIN_ONLY, () => members.updateMember(ids.target, person())],
  "reset a member's password": [ADMIN_ONLY, () => members.resetMemberPassword(ids.target, "password1")],
  "unlock a member": [ADMIN_ONLY, () => members.unlockMember(ids.target)],
  "delete a member": [ADMIN_ONLY, (w) => members.deleteMember(w.spare)],

  "create a role": [ADMIN_ONLY, () => roles.createRole({ name: `new-${run}-${randomUUID()}`, permissions: {} })],
  "edit a role": [ADMIN_ONLY, (w) => roles.updateRole(w.role, { permissions: { "project.read": "own" } })],
  "delete a role": [ADMIN_ONLY, (w) => roles.deleteRole(w.role)],

  "create a project status": [ADMIN_ONLY, () => statuses.createStatus("project", status(run))],
  "edit a project status": [ADMIN_ONLY, (w) => statuses.updateStatus("project", w.projectStatus, status(run))],
  "delete a project status": [ADMIN_ONLY, (w) => statuses.deleteStatus("project", w.projectStatus)],

  "set the default issue status": [ADMIN_ONLY, (w) => statuses.setDefaultStatus("issue", w.doing, w.project)],
  "reorder issue statuses": [ADMIN_ONLY, (w) => statuses.reorderStatuses("issue", [w.doing, w.todo], w.project)],
  "delete an issue status": [ADMIN_ONLY, (w) => statuses.deleteStatus("issue", w.doing, null, w.project)],
  "create a status preset": [ADMIN_ONLY, () => presets.createIssueStatusPreset(status(run))],
  "edit a status preset": [ADMIN_ONLY, (w) => presets.updateIssueStatusPreset(w.preset, status(run))],
  "preselect a status preset": [ADMIN_ONLY, (w) => presets.setIssueStatusPresetPreselected(w.preset, true)],
  "add a status preset to a project": [ADMIN_ONLY, (w) => presets.addIssueStatusPresetToProject(w.project, w.preset)],
  "delete a status preset": [ADMIN_ONLY, (w) => presets.deleteIssueStatusPreset(w.preset)],

  "create a label": [ADMIN_ONLY, () => issueOptions.createLabel({ name: `${run}-${randomUUID().slice(0, 8)}`, color: "#112233" })],
  "edit a label": [ADMIN_ONLY, (w) => issueOptions.updateLabel(w.label, { name: `${run}-${randomUUID().slice(0, 8)}`, color: "#445566" })],
  "delete a label": [ADMIN_ONLY, (w) => issueOptions.deleteLabel(w.label)],
  "create an issue template": [ADMIN_ONLY, () => issueOptions.createTemplate({ ...TEMPLATE, name: `${run}-${randomUUID()}` })],
  "edit an issue template": [ADMIN_ONLY, (w) => issueOptions.updateTemplate(w.template, { ...TEMPLATE, name: `${run}-${randomUUID()}` })],
  "delete an issue template": [ADMIN_ONLY, (w) => issueOptions.deleteTemplate(w.template)],
};

let otherProjectStatus = "";
const teamIds: string[] = [];
let counter = 0;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const freeIdentifier = () => Array.from({ length: 4 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join("");

async function build() {
  const tag = `${run}-${counter++}`;
  const inTeam = [ids.C, ids.L, ids.T, ids.M, ids.A, ids.target];
  const team = await prisma.team.create({
    data: { name: tag, identifier: `X${tag}`, issueCounter: 2, leadId: ids.T, members: { create: inTeam.map((userId) => ({ userId })) } },
  });
  teamIds.push(team.id);
  const project = await prisma.project.create({
    data: {
      name: tag, teamId: team.id, creatorId: ids.C, leadId: ids.L,
      members: { create: [{ userId: ids.L, role: "ADMIN" }, { userId: ids.target }] },
      issueStatuses: { create: [{ name: "Todo", isDefault: true, position: 0 }, { name: "Doing", position: 1 }] },
      milestones: { create: { name: "x" } },
      issues: {
        create: [1, 2].map((number) => ({
          id: `X${tag}-${number}`, number, title: "x", status: "Todo", creatorId: ids.A,
          comments: { create: { userId: number === 1 ? ids.A : ids.target, body: "x" } },
        })),
      },
    },
    include: { issueStatuses: { orderBy: { position: "asc" } }, milestones: true, issues: { orderBy: { number: "asc" }, include: { comments: true } } },
  });
  const trashed = await prisma.issue.create({ data: { id: `X${tag}-3`, number: 3, title: "x", status: "Todo", creatorId: ids.A, projectId: project.id } });
  await moveToTrash(trashed.id, { id: ids.T, name: "T" });
  const draft = await prisma.project.create({
    data: { name: `draft-${tag}`, teamId: team.id, creatorId: ids.C, leadId: ids.L, isDraft: true, members: { create: { userId: ids.L } } },
  });
  const [cycle, role, projectStatus, preset, spare, label, template] = await Promise.all([
    prisma.cycle.create({ data: { teamId: team.id, number: 1, startDate: new Date(0), targetDate: new Date(1) } }),
    prisma.workspaceRole.create({ data: { name: `role-${tag}`, permissions: "" } }),
    prisma.projectStatus.create({ data: { ...status(run), position: 900 } }),
    prisma.issueStatusPreset.create({ data: { ...status(run), position: 900 } }),
    prisma.user.create({ data: { name: tag, email: `${tag}@mx.invalid`, passwordHash: "x" } }),
    prisma.issueLabel.create({ data: { name: tag } }),
    prisma.issueTemplate.create({ data: { name: tag } }),
  ]);
  return {
    team: team.id, project: project.id, draft: draft.id, milestone: project.milestones[0].id, cycle: cycle.id,
    trashed: trashed.id, issue: project.issues[0].id, discussed: project.issues[1].id, comment: project.issues[0].comments[0].id,
    todo: project.issueStatuses[0].id, doing: project.issueStatuses[1].id,
    role: role.id, projectStatus: projectStatus.id, preset: preset.id, spare: spare.id, label: label.id, template: template.id, otherProjectStatus,
  };
}

// The database may return the same rows in a different order each time.
function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
  if (!value || typeof value !== "object" || value instanceof Date) return value;
  return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, sorted(v)]));
}

// Everything a call could have changed, to prove a refused one changed nothing.
async function snapshot(w: World) {
  return JSON.stringify(
    sorted(await Promise.all([
      prisma.team.findUnique({
        where: { id: w.team },
        include: { members: true, cycles: true, projects: { include: { members: true, trashedIssues: true, milestones: true, issueStatuses: true, issues: { include: { comments: true, activity: true } } } } },
      }),
      prisma.workspaceRole.findMany({ where: { name: { contains: run } }, orderBy: { id: "asc" } }),
      prisma.user.findMany({ where: { email: { contains: run } }, orderBy: { id: "asc" }, select: { id: true, name: true, passwordHash: true } }),
      prisma.projectStatus.findMany({ where: { name: { contains: run } }, orderBy: { id: "asc" } }),
      prisma.issueStatusPreset.findMany({ where: { name: { contains: run } }, orderBy: { id: "asc" } }),
      prisma.issueLabel.findMany({ where: { name: { contains: run } }, orderBy: { id: "asc" } }),
      prisma.issueTemplate.findMany({ where: { name: { contains: run } }, orderBy: { id: "asc" } }),
      prisma.team.count({ where: { name: run } }),
    ])),
    null,
    1,
  );
}

before(async () => {
  for (const key of [...Object.keys(people), "target"] as (keyof typeof ids)[]) {
    const { id } = await prisma.user.create({ data: { name: key, email: `${key}-${run}@mx.invalid`, passwordHash: "x" } });
    ids[key] = id;
    await prisma.session.create({ data: { id, userId: id, expiresAt: new Date(Date.now() + 600_000) } });
  }
  otherProjectStatus = (await getProjectStatuses()).find((s) => !s.isDefault)!.name;
  await getIssueStatusPresets();
});

after(async () => {
  await prisma.team.deleteMany({ where: { OR: [{ id: { in: teamIds } }, { name: run }] } });
  await prisma.auditEvent.deleteMany({ where: { actorId: { in: Object.values(ids) } } });
  await prisma.user.deleteMany({ where: { email: { contains: run } } });
  await prisma.workspaceRole.deleteMany({ where: { name: { contains: run } } });
  await prisma.projectStatus.deleteMany({ where: { name: { contains: run } } });
  await prisma.issueStatusPreset.deleteMany({ where: { name: { contains: run } } });
  await prisma.issueLabel.deleteMany({ where: { name: { contains: run } } });
  await prisma.issueTemplate.deleteMany({ where: { name: { contains: run } } });
  await prisma.$disconnect();
});

const REFUSED = /don't have (permission|access)|can edit this issue|discussion has started/;

for (const [index, preset] of [null, ...PRESETS].entries()) {
  test(`${preset?.name ?? "No role"}: every action as every kind of person`, async () => {
    const roleId = preset
      ? (await prisma.workspaceRole.create({ data: { name: `${preset.name}-${run}`, permissions: serializeGrants(preset.grants) } })).id
      : null;
    const everyone = (Object.keys(people) as Letter[]).map((l) => ids[l]);
    await prisma.user.updateMany({ where: { id: { in: everyone } }, data: { roleId } });

    const wrong: string[] = [];
    let w = await build();
    let clean = await snapshot(w);
    for (const [name, [row, call]] of Object.entries(cases)) {
      const allowed = index === 0 ? NOBODY : row[index - 1];
      const attempt = (letter: Letter) => {
        Object.assign(globalThis, { testSession: ids[letter] });
        return call(w).then(() => null, (e: Error) => e);
      };
      const letters = Object.keys(people) as Letter[];

      const refused = letters.filter((l) => !allowed.includes(l));
      for (const letter of refused) {
        const error = await attempt(letter);
        if (!error) wrong.push(`${name}, as ${people[letter]}: should be refused, but worked`);
        else if (!REFUSED.test(error.message)) wrong.push(`${name}, as ${people[letter]}: refused for another reason: ${error.message}`);
      }
      if (refused.length > 0) {
        const now = await snapshot(w);
        const before = clean.split("\n");
        const changed = now.split("\n").filter((line, i) => line !== before[i]);
        if (now !== clean) wrong.push(`${name}: refused, but something changed: ${changed.slice(0, 3).join(" ")}`);
      }

      for (const letter of letters.filter((l) => allowed.includes(l))) {
        const error = await attempt(letter);
        if (error) wrong.push(`${name}, as ${people[letter]}: should work, but: ${error.message}`);
        w = await build();
      }
      clean = await snapshot(w);
    }
    assert.deepEqual(wrong, []);
  });
}
