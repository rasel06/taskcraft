/* eslint-disable @typescript-eslint/no-require-imports */
// Prepares existing data for the CRUD permissions in src/lib/grants.ts.
//
//   npm run db:backfill                                 dry run: report and write a plan file
//   npm run db:backfill -- --apply backfill-plan.json   write exactly what the reviewed plan says
//
// A dry run never writes to the database. Edit the plan before applying it:
//   - projects[].creatorId: who owns the project (ids are listed under "people")
//   - outsiders[].addToTeam: true to add that person to the project's team
//   - delete any roles[] or usersWithoutRole[] entry that should be left alone
//
// Applying only fills gaps: anything that changed since the plan was made is
// skipped and reported, so running it again is safe. Old permission keys are
// kept, so the previous app version still works on the same data.
//
// Plain JavaScript because the production image has only Node 20 and scripts/.
const fs = require("node:fs");
const path = require("node:path");

const all = (...keys) => Object.fromEntries(keys.map((key) => [key, "all"]));
const crud = (resource, ...actions) => all(...actions.map((action) => `${resource}.${action}`));

// Must match ADMIN_GRANTS and MEMBER_GRANTS; tests/backfill.test.ts checks it.
const MEMBER = {
  "project.read": "member",
  "project.update": "own",
  "project.delete": "own",
  "milestone.create": "member",
  "milestone.update": "member",
  "issue.create": "member",
  "issue.update": "own",
  "comment.create": "member",
  "comment.update": "own",
  "comment.delete": "own",
  "team.read": "member",
  "team.update": "own",
  "team.manage_members": "own",
  "cycle.create": "member",
  "cycle.update": "member",
};

const ADMIN = {
  ...crud("project", "create", "read", "update", "delete"),
  ...crud("milestone", "create", "update", "delete"),
  ...crud("issue", "create", "update", "delete"),
  ...crud("comment", "create", "delete"),
  "comment.update": "own",
  ...crud("team", "create", "read", "update", "manage_members"),
  ...crud("cycle", "create", "update", "delete"),
  ...crud("member", "create", "read", "update", "delete", "reset_password"),
  ...crud("role", "create", "read", "update", "delete"),
  ...crud("project_status", "create", "update", "delete"),
  ...crud("issue_status", "create", "update", "delete"),
  ...crud("issue_label", "create", "update", "delete"),
  ...crud("issue_template", "create", "update", "delete"),
  ...crud("response_limit", "update"),
  ...crud("audit_log", "read"),
};

// What each old permission key allowed, on top of the Member defaults.
const FROM_OLD_KEY = {
  manage_members: crud("member", "create", "read", "update", "delete", "reset_password"),
  manage_roles: crud("role", "create", "read", "update", "delete"),
  manage_teams: {
    ...crud("team", "update", "manage_members"),
    ...crud("cycle", "create", "update", "delete"),
    ...crud("project", "update"),
    ...crud("milestone", "create", "update", "delete"),
    ...crud("issue", "update"),
  },
  create_projects: crud("project", "create", "delete"),
  manage_project_statuses: crud("project_status", "create", "update", "delete"),
  manage_issue_statuses: crud("issue_status", "create", "update", "delete"),
  delete_issues: crud("issue", "delete"),
  view_all_teams: all("team.read", "project.read", "issue.create", "comment.create"),
  view_all_projects: all("project.read", "issue.create", "comment.create"),
  view_audit_log: crud("audit_log", "read"),
};

const entriesOf = (csv) => csv.split(",").map((s) => s.trim()).filter(Boolean);
const hasGrants = (csv) => entriesOf(csv).some((entry) => entry.includes(":"));
const isAdminRole = (role) => role.isSystem && role.name === "Admin";

function grantsFor(role) {
  if (isAdminRole(role)) return ADMIN;
  return Object.assign({}, MEMBER, ...entriesOf(role.permissions).map((key) => FROM_OLD_KEY[key] ?? {}));
}

function withGrants(role) {
  if (hasGrants(role.permissions)) {
    // The built-in Admin role can't be edited, so it gets newer permissions here.
    const missing = isAdminRole(role) ? Object.entries(ADMIN).filter(([key]) => !entriesOf(role.permissions).some((e) => e.startsWith(`${key}:`))) : [];
    return [role.permissions, ...missing.map(([key, scope]) => `${key}:${scope}`)].join(",");
  }
  return [...entriesOf(role.permissions), ...Object.entries(grantsFor(role)).map(([key, scope]) => `${key}:${scope}`)].join(",");
}

function readScope(permissions) {
  return entriesOf(permissions).find((entry) => entry.startsWith("project.read:"))?.split(":")[1];
}

// "New project" notifications end with "👤 <name>  ·  🔗 ...": the only trace
// of who created a project before Project.creatorId existed.
function creatorFromLogs(messages, users) {
  const found = new Set();
  for (const message of messages) {
    const name = /👤 (.+?) {2}· {2}🔗/u.exec(message)?.[1].replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    const matches = users.filter((u) => u.name === name);
    if (matches.length !== 1) return null;
    found.add(matches[0]);
  }
  return found.size === 1 ? [...found][0] : null;
}

async function buildPlan(prisma) {
  const [users, roles, projects, teams, logs] = await Promise.all([
    prisma.user.findMany({ select: { id: true, name: true, roleId: true }, orderBy: { name: "asc" } }),
    prisma.workspaceRole.findMany({ include: { _count: { select: { users: true } } }, orderBy: { createdAt: "asc" } }),
    prisma.project.findMany({ include: { members: { select: { userId: true } } }, orderBy: { createdAt: "asc" } }),
    prisma.team.findMany({ include: { members: { select: { userId: true } } } }),
    prisma.notificationLog.findMany({ where: { event: "project_created" }, select: { projectId: true, message: true } }),
  ]);
  const memberRole = roles.find((r) => r.isSystem && r.name === "Member");
  if (!memberRole) throw new Error('The built-in "Member" role is missing');

  const userById = new Map(users.map((u) => [u.id, u]));
  const teamById = new Map(teams.map((t) => [t.id, t]));
  const roleOf = (user) => roles.find((r) => r.id === user.roleId);

  const plan = { people: Object.fromEntries(users.map((u) => [u.id, u.name])), roles: [], usersWithoutRole: [], projects: [], outsiders: [] };
  const gains = [];

  for (const role of roles.filter((r) => withGrants(r) !== r.permissions)) {
    plan.roles.push({ id: role.id, name: role.name, users: role._count.users, from: role.permissions, to: withGrants(role) });
  }
  for (const user of users.filter((u) => !u.roleId)) {
    plan.usersWithoutRole.push({ userId: user.id, name: user.name, roleId: memberRole.id, roleName: memberRole.name });
  }

  for (const project of projects) {
    const team = teamById.get(project.teamId);
    const logged = creatorFromLogs(logs.filter((l) => l.projectId === project.id).map((l) => l.message), users);
    const creatorId = project.creatorId ?? logged?.id ?? project.leadId;
    if (!project.creatorId) {
      plan.projects.push({
        projectId: project.id, name: project.name, team: team.name, lead: userById.get(project.leadId).name,
        creatorId, creator: userById.get(creatorId).name, source: logged ? "creation notification" : "current lead",
      });
    }

    const inProject = new Set(project.members.map((m) => m.userId));
    const inTeam = new Set(team.members.map((m) => m.userId));
    for (const user of users) {
      const role = roleOf(user);
      const old = entriesOf(role?.permissions ?? "");
      const before = inProject.has(user.id) || old.includes("view_all_teams") || old.includes("view_all_projects");
      const scope = readScope(withGrants(role ?? memberRole));
      // Mirrors projectWhere in src/lib/policy.ts: a draft stays hidden from teammates who weren't added to it.
      const after =
        scope === "all" || (!!scope && (creatorId === user.id || project.leadId === user.id)) || (scope === "member" && inTeam.has(user.id) && (!project.isDraft || inProject.has(user.id)));
      if (inProject.has(user.id) && !inTeam.has(user.id)) {
        plan.outsiders.push({
          teamId: team.id, team: team.name, projectId: project.id, project: project.name, userId: user.id, name: user.name,
          isLead: project.leadId === user.id, keepsAccessAnyway: after,
          otherProjectsInTeam: projects.filter((p) => p.teamId === team.id && p.id !== project.id).length,
          addToTeam: false,
        });
      }
      if (!before && after) gains.push({ project: project.name, name: user.name });
    }
  }
  return { plan, gains };
}

function report({ plan, gains }) {
  const section = (title, rows) => {
    console.log(`\n${title}: ${rows.length}`);
    for (const row of rows) console.log(`  - ${row}`);
  };
  section("Roles gaining CRUD grants (old keys kept)", plan.roles.map((r) => {
    const count = entriesOf(r.to).length - entriesOf(r.from).length;
    return `${r.name} (${r.users} users): +${count} grants`;
  }));
  section("Users without a role, to become Member", plan.usersWithoutRole.map((u) => u.name));
  section("Projects without a creator", plan.projects.map((p) => `${p.name} [${p.team}]: ${p.creator} (from ${p.source}; lead: ${p.lead})`));
  section("Project members outside the project's team", plan.outsiders.map((o) => {
    const outcome = o.keepsAccessAnyway ? "keeps access anyway" : "LOSES ACCESS unless added to the team";
    return `${o.name}${o.isLead ? " (lead)" : ""} on ${o.project} [${o.team}]: ${outcome}; team has ${o.otherProjectsInTeam} other project(s)`;
  }));
  section("Team members who will newly see a project", gains.map((g) => `${g.name}: ${g.project}`));
}

async function applyPlan(prisma, plan) {
  const done = [];
  const skipped = [];
  const record = (changed, text) => (changed ? done : skipped).push(text);

  await prisma.$transaction(
    async (tx) => {
      for (const r of plan.roles) {
        const { count } = await tx.workspaceRole.updateMany({ where: { id: r.id, permissions: r.from }, data: { permissions: r.to } });
        record(count, `role ${r.name}: grants added`);
      }
      for (const u of plan.usersWithoutRole) {
        const { count } = await tx.user.updateMany({ where: { id: u.userId, roleId: null }, data: { roleId: u.roleId } });
        record(count, `user ${u.name}: role ${u.roleName}`);
      }
      for (const p of plan.projects) {
        const creator = await tx.user.findUnique({ where: { id: p.creatorId }, select: { name: true } });
        if (!creator) throw new Error(`Project "${p.name}": no user with id "${p.creatorId}"`);
        const { count } = await tx.project.updateMany({ where: { id: p.projectId, creatorId: null }, data: { creatorId: p.creatorId } });
        record(count, `project ${p.name}: creator ${creator.name}`);
      }
      for (const o of plan.outsiders.filter((o) => o.addToTeam === true)) {
        const key = { teamId: o.teamId, userId: o.userId };
        const exists = await tx.teamMember.findUnique({ where: { teamId_userId: key } });
        if (!exists) await tx.teamMember.create({ data: key });
        record(!exists, `team ${o.team}: added ${o.name} (teamId ${o.teamId}, userId ${o.userId})`);
      }
    },
    { timeout: 60_000 },
  );
  return { done, skipped };
}

function parseArgs(args) {
  if (args.length === 0) return { planFile: "backfill-plan.json" };
  if (args.length === 2 && args[0] === "--out") return { planFile: args[1] };
  if (args.length === 2 && args[0] === "--apply") return { applyFile: args[1] };
  throw new Error("Usage: backfill-permissions.js [--out <plan file>] | --apply <reviewed plan file>");
}

async function main() {
  const { planFile, applyFile } = parseArgs(process.argv.slice(2));
  const { PrismaClient } = require("@prisma/client");
  const prisma = new PrismaClient();
  try {
    const url = process.env.DATABASE_URL ?? "";
    if (url.startsWith("file:")) {
      console.log(`Database: ${url}`);
    } else {
      const [{ name }] = await prisma.$queryRaw`SELECT current_database()::text AS name`;
      console.log(`Database: ${name}`);
    }

    if (applyFile) {
      const { done, skipped } = await applyPlan(prisma, JSON.parse(fs.readFileSync(applyFile, "utf8")));
      console.log(`\nApplied: ${done.length}`);
      for (const line of done) console.log(`  - ${line}`);
      console.log(`\nSkipped, already done or changed since the plan: ${skipped.length}`);
      for (const line of skipped) console.log(`  - ${line}`);
      return;
    }

    const result = await buildPlan(prisma);
    report(result);
    // "wx" refuses to overwrite a plan that may hold review edits.
    fs.writeFileSync(planFile, `${JSON.stringify(result.plan, null, 2)}\n`, { flag: "wx", mode: 0o600 });
    console.log(`\nDry run: nothing was changed. Plan written to ${path.resolve(planFile)}`);
  } finally {
    await prisma.$disconnect();
  }
}

module.exports = { ADMIN, MEMBER, FROM_OLD_KEY, grantsFor, withGrants, creatorFromLogs, buildPlan, applyPlan };

if (require.main === module) {
  main().catch((error) => {
    console.error(error.code === "EEXIST" ? `${error.path} already exists; review, move or pass --out <file>` : error.message);
    process.exitCode = 1;
  });
}
