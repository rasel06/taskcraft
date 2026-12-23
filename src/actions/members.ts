"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { changedFields, recordAudit } from "@/lib/audit";
import { authorize, hashPassword } from "@/lib/auth";
import { assertAccessManagerRemains } from "@/lib/access-managers";
import { coversGrants, parseGrants } from "@/lib/grants";
import { UserError, reportErrors } from "@/lib/action-result";

type Actor = Awaited<ReturnType<typeof authorize>>;

// Nobody may hand out a role that carries permissions they don't hold themselves.
async function assertCanAssignRole(actor: Actor, roleId: string | null) {
  if (!roleId) return null;
  const role = await prisma.workspaceRole.findUnique({ where: { id: roleId }, select: { name: true, permissions: true } });
  if (!role) throw new UserError("Role not found");
  if (!coversGrants(parseGrants(actor.role?.permissions), parseGrants(role.permissions))) {
    throw new UserError("You can't assign a role with more permissions than your own");
  }
  return role;
}

// Nor may they edit, reset or remove an account with more access than their own.
async function assertCanManageMember(actor: Actor, userId: string) {
  const target = await prisma.user.findUnique({ where: { id: userId }, include: { role: { select: { name: true, permissions: true } } } });
  if (!target) throw new UserError("Member not found");
  if (!coversGrants(parseGrants(actor.role?.permissions), parseGrants(target.role?.permissions))) {
    throw new UserError("You can't manage a member who has more permissions than you");
  }
  return target;
}

export const listMembers = reportErrors(async function () {
  await authorize({ action: "member.read" });
  return prisma.user.findMany({
    orderBy: { createdAt: "asc" },
    omit: { passwordHash: true },
    include: { teamMemberships: { include: { team: true } }, role: true },
  });
});

// Basic shape check so invalid addresses can't slip past the browser's
// type="email" when a server action is called directly.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const UNIQUE_FIELD_LABELS: Record<string, string> = {
  email: "email",
  bankId: "bank ID",
  fileNumber: "file number",
  mobile: "mobile number",
};

async function assertUnique(field: "email" | "bankId" | "fileNumber" | "mobile", value: string, excludeUserId?: string) {
  const existing = await prisma.user.findFirst({
    where: { [field]: value, ...(excludeUserId ? { id: { not: excludeUserId } } : {}) },
  });
  if (existing) throw new UserError(`Another member already uses this ${UNIQUE_FIELD_LABELS[field]}`);
}

export const createMember = reportErrors(async function (input: {
  name: string;
  email: string;
  bankId: string;
  fileNumber: string;
  mobile: string;
  password: string;
  roleId: string | null;
}) {
  const actor = await authorize({ action: "member.create" });
  const role = await assertCanAssignRole(actor, input.roleId);

  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  const bankId = input.bankId.trim();
  const fileNumber = input.fileNumber.trim();
  const mobile = input.mobile.trim();
  if (!name || !email || !bankId || !fileNumber || !mobile) {
    throw new UserError("Name, email, bank ID, file number, and mobile are required");
  }
  if (!EMAIL_RE.test(email)) throw new UserError("Enter a valid email address");
  if (input.password.length < 8) throw new UserError("Password must be at least 8 characters");

  await assertUnique("email", email);
  await assertUnique("bankId", bankId);
  await assertUnique("fileNumber", fileNumber);
  await assertUnique("mobile", mobile);

  const passwordHash = await hashPassword(input.password);
  await prisma.$transaction(async (tx) => {
    const member = await tx.user.create({
      // Whoever adds them knows this password, so they choose their own at first sign-in.
      data: { name, email, bankId, fileNumber, mobile, passwordHash, roleId: input.roleId, mustChangePassword: true },
    });
    await recordAudit({ action: "member.created", actor, target: member, changes: [{ field: "role", to: role?.name }] }, tx);
  });

  revalidatePath("/members");
});

export const updateMember = reportErrors(async function (
  userId: string,
  input: { name: string; email: string; bankId: string; fileNumber: string; mobile: string; roleId: string | null },
) {
  const admin = await authorize({ action: "member.update" });
  const before = await assertCanManageMember(admin, userId);
  const newRole = await assertCanAssignRole(admin, input.roleId);

  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  const bankId = input.bankId.trim();
  const fileNumber = input.fileNumber.trim();
  const mobile = input.mobile.trim();
  if (!name || !email || !bankId || !fileNumber || !mobile) {
    throw new UserError("Name, email, bank ID, file number, and mobile are required");
  }
  if (!EMAIL_RE.test(email)) throw new UserError("Enter a valid email address");

  await assertAccessManagerRemains({ userId, permissions: newRole?.permissions });

  await assertUnique("email", email, userId);
  await assertUnique("bankId", bankId, userId);
  await assertUnique("fileNumber", fileNumber, userId);
  await assertUnique("mobile", mobile, userId);

  // Contact details are logged as changed, without the values (see recordAudit).
  const details = { email, "bank ID": bankId, "file number": fileNumber, mobile };
  const changes = [
    ...changedFields({ name: before.name, role: before.role?.name }, { name, role: newRole?.name }),
    ...changedFields(
      { email: before.email, "bank ID": before.bankId, "file number": before.fileNumber, mobile: before.mobile },
      details,
    ).map(({ field }) => ({ field })),
  ];
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { name, email, bankId, fileNumber, mobile, roleId: input.roleId } }),
    ...(changes.length > 0 ? [recordAudit({ action: "member.updated", actor: admin, target: { id: userId, name }, changes })] : []),
  ]);

  revalidatePath("/members");
  revalidatePath("/", "layout");
});

export const resetMemberPassword = reportErrors(async function (userId: string, newPassword: string) {
  const actor = await authorize({ action: "member.reset_password" });
  const target = await assertCanManageMember(actor, userId);
  if (newPassword.length < 8) throw new UserError("Password must be at least 8 characters");

  const passwordHash = await hashPassword(newPassword);
  await prisma.$transaction([
    prisma.user.update({
      where: { id: userId },
      data: { passwordHash, mustChangePassword: true, failedLogins: 0, lockedUntil: null },
    }),
    prisma.session.deleteMany({ where: { userId } }),
    recordAudit({ action: "password.reset", actor, target }),
  ]);
  revalidatePath("/members");
});

// Ends the wait after too many wrong passwords. Resetting the password does so
// too, so this asks for the same permission.
export const unlockMember = reportErrors(async function (userId: string) {
  const actor = await authorize({ action: "member.reset_password" });
  const target = await assertCanManageMember(actor, userId);
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { failedLogins: 0, lockedUntil: null } }),
    recordAudit({ action: "member.unlocked", actor, target }),
  ]);
  revalidatePath("/members");
});

export const deleteMember = reportErrors(async function (userId: string) {
  const admin = await authorize({ action: "member.delete" });
  if (userId === admin.id) throw new UserError("You can't delete your own account");
  const target = await assertCanManageMember(admin, userId);

  await assertAccessManagerRemains({ userId, permissions: null });

  const leadsProjects = await prisma.project.count({ where: { leadId: userId } });
  if (leadsProjects > 0) {
    throw new UserError("Reassign their projects to a different lead before deleting this member");
  }

  await prisma.$transaction([
    prisma.user.delete({ where: { id: userId } }),
    recordAudit({ action: "member.deleted", actor: admin, target, changes: [{ field: "role", from: target.role?.name }] }),
  ]);
  revalidatePath("/members");
  revalidatePath("/", "layout");
});
