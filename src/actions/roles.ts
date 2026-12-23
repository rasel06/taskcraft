"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { changedFields, recordAudit } from "@/lib/audit";
import { authorize } from "@/lib/auth";
import { assertAccessManagerRemains } from "@/lib/access-managers";
import { coversGrants, isLockedRole, parseGrants, serializeGrants, withRequiredReads, type Grants } from "@/lib/grants";
import { UserError, reportErrors } from "@/lib/action-result";

// Never trust the shape of what the form sent: unknown actions and scopes are
// dropped, and the read permissions the rest depend on are filled in.
function cleanGrants(grants: Grants): Grants {
  return withRequiredReads(parseGrants(serializeGrants(grants ?? {})));
}

// Older permission keys no longer decide access. They are kept as they were so
// the previous app version can be restored.
function olderKeys(permissions: string) {
  return permissions.split(",").filter((entry) => entry && !entry.includes(":"));
}

type Actor = Awaited<ReturnType<typeof authorize>>;

// Nobody may create, change or delete a role that goes beyond their own permissions.
function assertWithinOwnPermissions(actor: Actor, grants: Grants) {
  if (!coversGrants(parseGrants(actor.role?.permissions), grants)) {
    throw new UserError("You can't manage a role with more permissions than your own");
  }
}

export const createRole = reportErrors(async function (input: { name: string; permissions: Grants }) {
  const actor = await authorize({ action: "role.create" });
  const grants = cleanGrants(input.permissions);
  assertWithinOwnPermissions(actor, grants);

  const name = input.name.trim();
  if (!name) throw new UserError("Role name is required");

  const existing = await prisma.workspaceRole.findUnique({ where: { name } });
  if (existing) throw new UserError(`A role named "${name}" already exists`);

  const role = await prisma.$transaction(async (tx) => {
    const created = await tx.workspaceRole.create({ data: { name, permissions: serializeGrants(grants) } });
    await recordAudit({ action: "role.created", actor, target: created, changes: changedFields({}, grants) }, tx);
    return created;
  });

  revalidatePath("/settings/roles");
  return role;
});

export const updateRole = reportErrors(async function (roleId: string, input: { name?: string; permissions?: Grants }) {
  const actor = await authorize({ action: "role.update" });
  const current = await prisma.workspaceRole.findUnique({ where: { id: roleId }, select: { name: true, isSystem: true, permissions: true } });
  if (!current) throw new UserError("Role not found");
  if (isLockedRole(current)) throw new UserError("The built-in Admin role can't be changed");
  assertWithinOwnPermissions(actor, parseGrants(current.permissions));

  const data: { name?: string; permissions?: string } = {};
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) throw new UserError("Role name is required");
    const existing = await prisma.workspaceRole.findFirst({ where: { name, id: { not: roleId } } });
    if (existing) throw new UserError(`A role named "${name}" already exists`);
    data.name = name;
  }
  if (input.permissions !== undefined) {
    const grants = cleanGrants(input.permissions);
    assertWithinOwnPermissions(actor, grants);
    data.permissions = [...olderKeys(current.permissions), serializeGrants(grants)].filter(Boolean).join(",");
    await assertAccessManagerRemains({ roleId, permissions: data.permissions });
  }

  const changes = [
    ...changedFields({ name: current.name }, { name: data.name ?? current.name }),
    ...changedFields(parseGrants(current.permissions), parseGrants(data.permissions ?? current.permissions)),
  ];
  const [role] = await prisma.$transaction([
    prisma.workspaceRole.update({ where: { id: roleId }, data }),
    ...(changes.length > 0 ? [recordAudit({ action: "role.updated", actor, target: { id: roleId, name: data.name ?? current.name }, changes })] : []),
  ]);
  revalidatePath("/settings/roles");
  revalidatePath("/members");
  revalidatePath("/", "layout");
  return role;
});

export const deleteRole = reportErrors(async function (roleId: string) {
  const actor = await authorize({ action: "role.delete" });

  const role = await prisma.workspaceRole.findUnique({ where: { id: roleId }, include: { _count: { select: { users: true } } } });
  if (!role) throw new UserError("Role not found");
  assertWithinOwnPermissions(actor, parseGrants(role.permissions));
  if (role.isSystem) throw new UserError("Built-in roles can't be deleted");
  if (role._count.users > 0) throw new UserError("Reassign members off this role before deleting it");

  await prisma.$transaction([
    prisma.workspaceRole.delete({ where: { id: roleId } }),
    recordAudit({ action: "role.deleted", actor, target: role, changes: changedFields(parseGrants(role.permissions), {}) }),
  ]);
  revalidatePath("/settings/roles");
});
