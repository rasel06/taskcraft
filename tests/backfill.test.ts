import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { after, test } from "node:test";
import { ADMIN_GRANTS, MEMBER_GRANTS, allowedScopes, parseGrants, type ActionKey } from "@/lib/grants";
import { isAllowed } from "@/lib/policy";
import { prisma } from "@/lib/prisma";

const backfill = createRequire(import.meta.url)("../scripts/backfill-permissions.js");
const run = randomUUID().slice(0, 8);
after(() => prisma.$disconnect());

test("the script's defaults match the registry", () => {
  assert.deepEqual(backfill.ADMIN, ADMIN_GRANTS);
  assert.deepEqual(parseGrants(backfill.withGrants({ name: "Admin", isSystem: true, permissions: "" })), ADMIN_GRANTS);
  assert.deepEqual(parseGrants(backfill.withGrants({ name: "Member", isSystem: true, permissions: "" })), MEMBER_GRANTS);
  assert.deepEqual(backfill.MEMBER, MEMBER_GRANTS);
});

test("every old key is translated to valid grants", () => {
  assert.deepEqual(Object.keys(backfill.FROM_OLD_KEY).sort(), [
    "create_projects", "delete_issues", "manage_issue_statuses", "manage_members", "manage_project_statuses",
    "manage_roles", "manage_teams", "view_all_projects", "view_all_teams", "view_audit_log",
  ]);
  for (const grants of Object.values(backfill.FROM_OLD_KEY)) {
    for (const [key, scope] of Object.entries(grants as object)) assert.ok(allowedScopes(key as ActionKey).includes(scope), key);
  }
});

test("a role keeps its old keys, never loses a Member default, and is only converted once", () => {
  const role = { name: "Custom", isSystem: false, permissions: "manage_teams,view_audit_log" };
  const to = backfill.withGrants(role);
  assert.ok(to.startsWith("manage_teams,view_audit_log,"));
  assert.equal(parseGrants(to)["team.update"], "all");
  assert.equal(parseGrants(to)["comment.update"], "own");
  assert.equal(parseGrants(to)["project.create"], undefined);
  assert.equal(backfill.withGrants({ ...role, permissions: to }), to);
  // A custom role that happens to be called Admin gets nothing extra.
  assert.equal(parseGrants(backfill.withGrants({ name: "Admin", isSystem: false, permissions: "" }))["role.update"], undefined);
});

test("the built-in Admin role gets permissions added later, a custom role doesn't", () => {
  const permissions = "manage_roles,project.create:all,role.update:all";
  const admin = backfill.withGrants({ name: "Admin", isSystem: true, permissions });
  assert.ok(admin.startsWith(permissions));
  assert.deepEqual(parseGrants(admin), ADMIN_GRANTS);
  assert.equal(backfill.withGrants({ name: "Admin", isSystem: true, permissions: admin }), admin);
  assert.equal(backfill.withGrants({ name: "Admin", isSystem: false, permissions }), permissions);
});

test("reads the creator from notifications only when unambiguous", () => {
  const users = [{ id: "1", name: "A & B" }, { id: "2", name: "Twin" }, { id: "3", name: "Twin" }, { id: "4", name: "C" }];
  const from = (name: string) => `📁 *New Project*\n_x_\n\n👤 ${name}  ·  🔗 <http://x|Open>`;
  assert.equal(backfill.creatorFromLogs([from("A &amp; B"), from("A &amp; B")], users)?.id, "1");
  for (const logs of [[], [from("Twin")], [from("Gone")], [from("C"), from("A &amp; B")], ["garbage"]]) {
    assert.equal(backfill.creatorFromLogs(logs, users), null);
  }
});

test("applying a plan writes only what was reviewed, and only once", async () => {
  const user = (name: string, roleId: string | null) =>
    prisma.user.create({ data: { name: `${name}-${run}`, email: `${name}-${run}@bf.invalid`, passwordHash: "x", roleId } });
  const permissions = backfill.withGrants({ name: "Member", isSystem: true, permissions: "" });
  await prisma.workspaceRole.upsert({ where: { name: "Member" }, create: { name: "Member", isSystem: true, permissions }, update: { permissions } });
  const role = await prisma.workspaceRole.create({ data: { name: `R-${run}`, permissions: "delete_issues" } });
  const [lead, creator, outsider, noRole] = await Promise.all([user("lead", role.id), user("creator", role.id), user("outsider", role.id), user("norole", null)]);
  const team = await prisma.team.create({ data: { name: run, identifier: `B${run}`, members: { create: [{ userId: noRole.id }] } } });
  const project = await prisma.project.create({
    data: { name: run, teamId: team.id, leadId: lead.id, members: { create: [{ userId: lead.id }, { userId: outsider.id }] } },
  });
  const draft = await prisma.project.create({
    data: { name: `${run}-draft`, isDraft: true, teamId: team.id, leadId: lead.id, members: { create: [{ userId: lead.id }] } },
  });
  try {
    const { plan, gains } = await backfill.buildPlan(prisma);
    const untouched = await prisma.project.findUniqueOrThrow({ where: { id: project.id } });
    assert.equal(untouched.creatorId, null, "building a plan writes nothing");
    const gained = gains.filter((g: { name: string }) => g.name === noRole.name).map((g: { project: string }) => g.project);
    assert.deepEqual(gained, [project.name], "a teammate will newly see the project, but not the draft");

    // Keep only this test's records; other test files share the database.
    const mine = {
      roles: plan.roles.filter((r: { id: string }) => r.id === role.id),
      usersWithoutRole: plan.usersWithoutRole.filter((u: { userId: string }) => u.userId === noRole.id),
      projects: plan.projects.filter((p: { projectId: string }) => p.projectId === project.id),
      outsiders: plan.outsiders.filter((o: { projectId: string }) => o.projectId === project.id),
    };
    assert.deepEqual([mine.roles.length, mine.usersWithoutRole.length, mine.projects.length, mine.outsiders.length], [1, 1, 1, 2]);
    assert.equal(mine.projects[0].creatorId, lead.id);
    const seen = Object.fromEntries(mine.outsiders.map((o: { userId: string; keepsAccessAnyway: boolean }) => [o.userId, o.keepsAccessAnyway]));
    assert.deepEqual(seen, { [lead.id]: true, [outsider.id]: false });

    mine.projects[0].creatorId = creator.id;
    mine.outsiders.find((o: { userId: string }) => o.userId === outsider.id).addToTeam = true;

    await assert.rejects(backfill.applyPlan(prisma, { ...mine, projects: [{ ...mine.projects[0], creatorId: "nobody" }] }), /no user with id/);
    assert.equal((await prisma.workspaceRole.findUniqueOrThrow({ where: { id: role.id } })).permissions, "delete_issues", "a failed run rolls back");

    const first = await backfill.applyPlan(prisma, mine);
    assert.deepEqual([first.done.length, first.skipped.length], [4, 0]);
    const second = await backfill.applyPlan(prisma, mine);
    assert.deepEqual([second.done.length, second.skipped.length], [0, 4]);

    const canRead = async (id: string, projectId = project.id) =>
      isAllowed(await prisma.user.findUnique({ where: { id }, include: { role: true } }), { action: "project.read", projectId });
    assert.deepEqual(await Promise.all([creator, outsider, noRole, lead].map((u) => canRead(u.id))), [true, true, true, true]);
    assert.equal(await canRead(noRole.id, draft.id), false, "the app hides the draft from teammates too");
  } finally {
    await prisma.team.delete({ where: { id: team.id } });
    await prisma.user.deleteMany({ where: { id: { in: [lead.id, creator.id, outsider.id, noRole.id] } } });
    await prisma.workspaceRole.delete({ where: { id: role.id } });
  }
});
