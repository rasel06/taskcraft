import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { POST } from "@/app/api/auth/login/route";
import { AUDIT_ACTIONS } from "@/lib/audit-labels";
import { getCurrentUser, getSessionUser, hashPassword, verifyPassword } from "@/lib/auth";
import { ADMIN_GRANTS, MEMBER_GRANTS, serializeGrants } from "@/lib/grants";
import { prisma } from "@/lib/prisma";
import * as membersActions from "@/actions/members";
import * as rolesActions from "@/actions/roles";
import * as teamsActions from "@/actions/teams";
import * as usersActions from "@/actions/users";
import { unwrap } from "./unwrap";

const members = unwrap(membersActions);
const roles = unwrap(rolesActions);
const teams = unwrap(teamsActions);
const users = unwrap(usersActions);

const run = randomUUID().slice(0, 8);
const RIGHT = `Right-${run}`;
const userIds: string[] = [];
let hash = "";
let adminRole = "";
let memberRole = "";
let admin = "";
let id = "";
let email = "";

const signIn = (session: string | null) => Object.assign(globalThis, { testSession: session });

async function person(name: string, roleId: string, passwordHash = hash) {
  const user = await prisma.user.create({ data: { name: `${name}-${run}`, email: `${name}-${randomUUID()}@login.invalid`, passwordHash, roleId } });
  userIds.push(user.id);
  return user;
}

async function session(userId: string) {
  const { id } = await prisma.session.create({ data: { userId, expiresAt: new Date(Date.now() + 600_000) } });
  signIn(id);
}

async function login(address: string, password: string) {
  const body = new FormData();
  body.set("email", address);
  body.set("password", password);
  const response = await POST(new Request("http://test.invalid/api/auth/login", { method: "POST", body, headers: { accept: "application/json" } }));
  return { status: response.status, body: JSON.stringify(await response.json()) };
}

const state = () => prisma.user.findUniqueOrThrow({ where: { id } });
const events = (where: object) => prisma.auditEvent.findMany({ where, orderBy: { createdAt: "asc" } });

before(async () => {
  hash = await hashPassword(RIGHT);
  adminRole = (await prisma.workspaceRole.create({ data: { name: `login-admin-${run}`, permissions: serializeGrants(ADMIN_GRANTS) } })).id;
  memberRole = (await prisma.workspaceRole.create({ data: { name: `login-member-${run}`, permissions: serializeGrants(MEMBER_GRANTS) } })).id;
  admin = (await person("admin", adminRole)).id;
});

beforeEach(async () => {
  ({ id, email } = await person("user", memberRole));
  signIn(null);
});

after(async () => {
  await prisma.auditEvent.deleteMany({ where: { OR: [{ actorId: { in: userIds } }, { targetId: { in: userIds } }] } });
  await prisma.team.deleteMany({ where: { name: { contains: run } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
  await prisma.workspaceRole.deleteMany({ where: { name: { contains: run } } });
  await prisma.$disconnect();
});

test("five wrong passwords lock the account, even for the right one, until the time is up", async () => {
  for (let i = 0; i < 4; i++) assert.equal((await login(email, "wrong")).status, 401);
  assert.equal((await state()).lockedUntil, null);
  const fifth = await login(email, "wrong");
  const until = (await state()).lockedUntil!.getTime() - Date.now();
  assert.ok(until > 14 * 60_000 && until <= 15 * 60_000);

  // Nothing in the answer tells a guesser that the password was right, or that the account exists.
  const right = await login(email, RIGHT);
  assert.deepEqual(right, fifth);
  assert.deepEqual(await login(`nobody-${run}@login.invalid`, "wrong"), fifth);
  assert.equal(await prisma.session.count({ where: { userId: id } }), 0);

  await prisma.user.update({ where: { id }, data: { lockedUntil: new Date(Date.now() - 1000) } });
  assert.equal((await login(email, RIGHT)).status, 200);
  assert.equal((await state()).lockedUntil, null);

  const log = (await events({ OR: [{ targetId: id }, { actorId: id }] })).map((e) => e.action);
  assert.deepEqual(log, [...Array(5).fill("login.failed"), "login.locked", "login.succeeded"]);
});

test("a right password starts the count again", async () => {
  for (let round = 0; round < 2; round++) {
    for (let i = 0; i < 4; i++) await login(email, "wrong");
    assert.equal((await login(email, RIGHT)).status, 200);
  }
  assert.equal((await state()).failedLogins, 0);
});

test("guesses sent all at once don't get past the limit", async () => {
  await Promise.all(Array.from({ length: 25 }, () => login(email, "wrong")));
  const checked = await prisma.auditEvent.count({ where: { targetId: id, action: "login.failed" } });
  assert.ok(checked > 0 && checked <= 5, `${checked} passwords were checked`);
});

test("an admin can unlock an account; an ordinary member can't", async () => {
  for (let i = 0; i < 5; i++) await login(email, "wrong");
  await session((await person("other", memberRole)).id);
  await assert.rejects(members.unlockMember(id), /don't have permission/);
  await session(admin);
  await members.unlockMember(id);
  assert.equal((await login(email, RIGHT)).status, 200);
});

test("an easy password has to be changed before anything else works", async () => {
  await prisma.user.update({ where: { id }, data: { passwordHash: await hashPassword("password123") } });
  assert.equal((await login(email, "password123")).status, 200);
  const { id: sessionId } = await prisma.session.findFirstOrThrow({ where: { userId: id } });
  signIn(sessionId);
  assert.equal((await getSessionUser())?.id, id);
  assert.equal(await getCurrentUser(), null);
  await assert.rejects(users.updateProfile(id, { name: "x" }), /Not signed in/);

  const change = (currentPassword: string, newPassword: string) => users.changeOwnPassword({ currentPassword, newPassword });
  await assert.rejects(change("password123", "Password123"), /easy to guess/);
  await assert.rejects(change("password123", "short"), /at least 8/);
  await assert.rejects(change("not it", `New-${run}`), /incorrect/);
  await change("password123", `New-${run}`);
  assert.equal(await prisma.session.count({ where: { userId: id } }), 0, "signed out everywhere");
  assert.equal((await login(email, `New-${run}`)).status, 200);
  assert.equal((await state()).mustChangePassword, false);
});

test("a password someone else chose has to be changed, and can't be kept", async () => {
  await session(id);
  await session(admin);
  await members.resetMemberPassword(id, `Temp-${run}`);
  assert.equal(await prisma.session.count({ where: { userId: id } }), 0);
  assert.equal((await state()).mustChangePassword, true);
  await session(id);
  await assert.rejects(users.changeOwnPassword({ currentPassword: `Temp-${run}`, newPassword: `Temp-${run}` }), /aren't using now/);

  await session(admin);
  const tag = randomUUID().slice(0, 12);
  await members.createMember({ name: `new-${run}`, email: `${tag}@login.invalid`, bankId: tag, fileNumber: tag, mobile: tag, password: "temporary-1", roleId: memberRole });
  const added = await prisma.user.findUniqueOrThrow({ where: { email: `${tag}@login.invalid` } });
  userIds.push(added.id);
  assert.equal(added.mustChangePassword, true);
});

test("wrong current passwords count too", async () => {
  await session(id);
  const change = (currentPassword: string) => users.changeOwnPassword({ currentPassword, newPassword: `New-${run}` });
  for (let i = 0; i < 5; i++) await assert.rejects(change("wrong"), /incorrect|Too many/);
  await assert.rejects(change(RIGHT), /Too many/);
  assert.ok(await verifyPassword(RIGHT, (await state()).passwordHash));
});

test("the audit log says who changed what, and leaves secrets and contact details out", async () => {
  await session(admin);
  const role = await roles.createRole({ name: `logged-${run}`, permissions: { "project.read": "member" } });
  await roles.updateRole(role.id, { permissions: { "project.read": "all" } });
  await roles.updateRole(role.id, { permissions: { "project.read": "all" } }); // nothing changed, nothing logged
  await members.updateMember(id, { name: `renamed-${run}`, email, bankId: `b${run}`, fileNumber: `f${run}`, mobile: `m${run}`, roleId: role.id });
  await members.resetMemberPassword(id, `Temp-${run}`);
  const team = await prisma.team.create({ data: { name: `team-${run}`, identifier: `L${run}` } });
  await teams.addTeamMember(team.id, id);
  await teams.addTeamMember(team.id, id);
  await teams.removeTeamMember(team.id, id);
  await members.deleteMember(id);

  const about = async (targetId: string) => (await events({ targetId })).map((e) => [e.action, e.actorName, e.changes]);
  const who = `admin-${run}`;
  assert.deepEqual(await about(role.id), [
    ["role.created", who, [{ field: "project.read", from: null, to: "member" }]],
    ["role.updated", who, [{ field: "project.read", from: "member", to: "all" }]],
  ]);
  assert.deepEqual(await about(id), [
    ["member.updated", who, [
      { field: "name", from: `user-${run}`, to: `renamed-${run}` },
      { field: "role", from: `login-member-${run}`, to: `logged-${run}` },
      ...["bank ID", "file number", "mobile"].map((field) => ({ field, from: null, to: null })),
    ]],
    ["password.reset", who, null],
    ["team.member_added", who, [{ field: "team", from: null, to: `team-${run}` }]],
    ["team.member_removed", who, [{ field: "team", from: `team-${run}`, to: null }]],
    ["member.deleted", who, [{ field: "role", from: `logged-${run}`, to: null }]],
  ]);

  const everything = JSON.stringify(await events({ OR: [{ actorId: { in: userIds } }, { targetId: { in: userIds } }] }));
  for (const secret of [`Temp-${run}`, "temporary-1", RIGHT, "$2", "@login.invalid", `b${run}`, `m${run}`]) {
    assert.ok(!everything.includes(secret), `${secret} is in the audit log`);
  }
});

test("a refused change is not logged as done", async () => {
  await session(id);
  await assert.rejects(roles.createRole({ name: `refused-${run}`, permissions: {} }), /don't have permission/);
  await assert.rejects(members.deleteMember(admin), /don't have permission/);
  assert.equal(await prisma.auditEvent.count({ where: { actorId: id } }), 0);
});

test("every logged action has wording", async () => {
  for (const { action } of await prisma.auditEvent.findMany({ distinct: ["action"], select: { action: true } })) {
    assert.ok(Object.hasOwn(AUDIT_ACTIONS, action), action);
  }
});
