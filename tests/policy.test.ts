import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { ACTION_KEYS, MEMBER_GRANTS, SCOPES, allowedScopes, serializeGrants, type ActionKey, type Grants, type Scope } from "@/lib/grants";
import { commentWhere, isAllowed, issueWhere, projectWhere, teamWhere, type AccessRequest } from "@/lib/policy";
import { prisma } from "@/lib/prisma";

const run = randomUUID().slice(0, 8);
const people = ["creator", "teamLead", "projectLead", "teamMember", "author", "projectMember", "outsider"] as const;
type Person = (typeof people)[number];

// creator, projectLead and projectMember are deliberately not in the team:
// being on the project's own member list gives no access.
const inTeam: Person[] = ["teamLead", "teamMember", "author"];
const ids = {} as Record<Person, string>;
const target = { teamId: "", projectId: "", milestoneId: "", cycleId: "", issueId: `T-${run}`, commentId: "" };

const as = (person: Person, grants: Grants) => ({ id: ids[person], role: { permissions: serializeGrants(grants) } });
const ask = (person: Person, grants: Grants, action: ActionKey, over = {}) =>
  isAllowed(as(person, grants), { action, ...target, ...over } as AccessRequest);
const SEE_ALL: Grants = { "project.read": "all", "team.read": "all" };

before(async () => {
  for (const name of people) {
    ids[name] = (await prisma.user.create({ data: { name, email: `${name}-${run}@test.invalid`, passwordHash: "x" } })).id;
  }
  const team = await prisma.team.create({
    data: { name: run, identifier: run, leadId: ids.teamLead, members: { create: inTeam.map((p) => ({ userId: ids[p] })) } },
  });
  const project = await prisma.project.create({
    data: {
      name: run, teamId: team.id, leadId: ids.projectLead, creatorId: ids.creator,
      members: { create: [{ userId: ids.projectLead }, { userId: ids.projectMember }] },
    },
  });
  const milestone = await prisma.milestone.create({ data: { name: run, projectId: project.id } });
  const cycle = await prisma.cycle.create({ data: { teamId: team.id, number: 1, startDate: new Date(0), targetDate: new Date(1) } });
  await prisma.issue.create({ data: { id: target.issueId, number: 1, title: run, projectId: project.id, creatorId: ids.author } });
  const comment = await prisma.issueComment.create({ data: { issueId: target.issueId, userId: ids.author, body: "x" } });
  Object.assign(target, { teamId: team.id, projectId: project.id, milestoneId: milestone.id, cycleId: cycle.id, commentId: comment.id });
});

after(async () => {
  await prisma.team.deleteMany({ where: { identifier: run } });
  await prisma.user.deleteMany({ where: { id: { in: Object.values(ids) } } });
  await prisma.$disconnect();
});

// Who "own" covers, by what the action is checked against.
function owners(action: ActionKey): Person[] {
  if (/^(team|cycle)\.|^project\.create$/.test(action)) return ["teamLead"];
  // Leading a project allows editing it, but not deleting it.
  if (action === "project.read" || action === "project.update") return ["creator", "projectLead"];
  if (/^(project|milestone)\.|^(issue|comment)\.create$/.test(action)) return ["creator"];
  if (action.startsWith("issue.")) return ["author", "teamLead", "projectLead"];
  return ["author"];
}

test("every action, scope and relationship", async () => {
  let checks = 0;
  for (const action of ACTION_KEYS) {
    const workspaceWide = allowedScopes(action).length === 1 && allowedScopes(action)[0] === "all";
    for (const scope of [undefined, ...allowedScopes(action)] as (Scope | undefined)[]) {
      const rest = { ...SEE_ALL };
      delete rest[action];
      // Reading is tested on its own; for the rest, the parent is visible to all.
      const grants: Grants = scope ? { ...rest, [action]: scope } : rest;
      await Promise.all(
        people.map(async (person) => {
          const expected =
            scope === "all" || (!!scope && !workspaceWide && (owners(action).includes(person) || (scope === "member" && inTeam.includes(person))));
          assert.equal(await ask(person, grants, action), expected, `${action}:${scope ?? "none"} as ${person}`);
          checks++;
        }),
      );
    }
  }
  assert.ok(checks > 500, `only ${checks} checks ran`);
});

test("changing something requires being able to see it", async () => {
  for (const action of ACTION_KEYS.filter((k) => allowedScopes(k).length > 1 || k === "comment.update")) {
    if (action.endsWith(".read")) continue;
    const grants: Grants = { [action]: allowedScopes(action).at(-1) };
    for (const person of people) assert.equal(await ask(person, grants, action), false, `${action} as ${person}`);
  }
});

test("no user, no role and unknown records are denied", async () => {
  const request = { action: "project.read", projectId: target.projectId } as const;
  assert.equal(await isAllowed(null, request), false);
  assert.equal(await isAllowed({ id: ids.creator, role: null }, request), false);
  assert.equal(await isAllowed({ id: ids.creator, role: { permissions: "manage_teams,view_all_projects" } }, request), false);
  assert.equal(await ask("creator", SEE_ALL, "project.read", { projectId: "nope" }), false);
});

test("an issue's creator loses edit rights once someone else comments", async () => {
  const issue = await prisma.issue.create({
    data: { id: `T2-${run}`, number: 2, title: run, projectId: target.projectId, creatorId: ids.teamMember },
  });
  const canEdit = () => ask("teamMember", MEMBER_GRANTS, "issue.update", { issueId: issue.id });
  const comment = (userId: string | null) => prisma.issueComment.create({ data: { issueId: issue.id, userId, body: "x" } });

  assert.equal(await canEdit(), true);
  await comment(ids.teamMember);
  assert.equal(await canEdit(), true);
  const fromDeletedUser = await comment(null);
  assert.equal(await canEdit(), false);
  await prisma.issueComment.delete({ where: { id: fromDeletedUser.id } });
  assert.equal(await canEdit(), true);
  await comment(ids.outsider);
  assert.equal(await canEdit(), false);
  await prisma.issue.delete({ where: { id: issue.id } });
});

test("lists return exactly the records single checks allow", async () => {
  for (const scope of SCOPES) {
    const grants: Grants = {
      "project.read": scope, "team.read": scope, "issue.delete": scope, "comment.delete": scope,
    };
    for (const person of people) {
      const user = as(person, grants);
      const [projects, teams, issues, comments] = await Promise.all([
        prisma.project.count({ where: { AND: [projectWhere(user, "project.read"), { id: target.projectId }] } }),
        prisma.team.count({ where: { AND: [teamWhere(user, "team.read"), { id: target.teamId }] } }),
        prisma.issue.count({ where: { AND: [issueWhere(user, "issue.delete"), { id: target.issueId }] } }),
        prisma.issueComment.count({ where: { AND: [commentWhere(user, "comment.delete"), { id: target.commentId }] } }),
      ]);
      const label = `${scope} as ${person}`;
      assert.equal(projects > 0, await ask(person, grants, "project.read"), label);
      assert.equal(teams > 0, await ask(person, grants, "team.read"), label);
      assert.equal(issues > 0, await ask(person, grants, "issue.delete"), label);
      assert.equal(comments > 0, await ask(person, grants, "comment.delete"), label);
    }
  }
});
