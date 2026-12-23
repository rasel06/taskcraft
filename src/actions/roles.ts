"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { authorize } from "@/lib/auth";
import { MEMBER_GRANTS, coversGrants, parseGrants, serializeGrants } from "@/lib/grants";
import { PERMISSIONS, holdsAllPermissions, type PermissionKey } from "@/lib/permissions";

// The role form still edits the older keys, which no longer decide access but
// are kept so the previous app version can be restored. Grants pass through
// unchanged until the form can edit them.
function withGrants(keys: string[], grants: string) {
  return [...sanitizePermissions(keys), grants].filter(Boolean).join(",");
}

const VALID_KEYS = new Set(PERMISSIONS.map((p) => p.key));

function sanitizePermissions(keys: string[]): PermissionKey[] {
  return Array.from(new Set(keys.filter((k) => VALID_KEYS.has(k as PermissionKey)))) as PermissionKey[];
}

type Actor = Awaited<ReturnType<typeof authorize>>;

// Nobody may create, change or delete a role that goes beyond their own permissions.
function assertWithinOwnPermissions(actor: Actor, permissions: string) {
  const withinGrants = coversGrants(parseGrants(actor.role?.permissions), parseGrants(permissions));
  if (!withinGrants || !holdsAllPermissions(actor, permissions)) {
    throw new Error("You can't manage a role with more permissions than your own");
  }
}

export async function createRole(input: { name: string; permissions: string[] }) {
  const actor = await authorize({ action: "role.create" });
  const permissions = withGrants(input.permissions, serializeGrants(MEMBER_GRANTS));
  assertWithinOwnPermissions(actor, permissions);

  const name = input.name.trim();
  if (!name) throw new Error("Role name is required");

  const existing = await prisma.workspaceRole.findUnique({ where: { name } });
  if (existing) throw new Error(`A role named "${name}" already exists`);

  const role = await prisma.workspaceRole.create({
    data: { name, permissions },
  });

  revalidatePath("/settings/roles");
  return role;
}

export async function updateRole(roleId: string, input: { name?: string; permissions?: string[] }) {
  const actor = await authorize({ action: "role.update" });
  const current = await prisma.workspaceRole.findUnique({ where: { id: roleId }, select: { permissions: true } });
  if (!current) throw new Error("Role not found");
  assertWithinOwnPermissions(actor, current.permissions);

  const data: { name?: string; permissions?: string } = {};
  if (input.name !== undefined) {
    const name = input.name.trim();
    if (!name) throw new Error("Role name is required");
    const existing = await prisma.workspaceRole.findFirst({ where: { name, id: { not: roleId } } });
    if (existing) throw new Error(`A role named "${name}" already exists`);
    data.name = name;
  }
  if (input.permissions !== undefined) {
    data.permissions = withGrants(input.permissions, serializeGrants(parseGrants(current.permissions)));
    assertWithinOwnPermissions(actor, data.permissions);
  }

  const role = await prisma.workspaceRole.update({ where: { id: roleId }, data });
  revalidatePath("/settings/roles");
  revalidatePath("/members");
  revalidatePath("/", "layout");
  return role;
}

export async function deleteRole(roleId: string) {
  const actor = await authorize({ action: "role.delete" });

  const role = await prisma.workspaceRole.findUnique({ where: { id: roleId }, include: { _count: { select: { users: true } } } });
  if (!role) throw new Error("Role not found");
  assertWithinOwnPermissions(actor, role.permissions);
  if (role.isSystem) throw new Error("Built-in roles can't be deleted");
  if (role._count.users > 0) throw new Error("Reassign members off this role before deleting it");

  await prisma.workspaceRole.delete({ where: { id: roleId } });
  revalidatePath("/settings/roles");
}
