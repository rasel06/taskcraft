import { prisma } from "@/lib/prisma";
import { coversGrants, parseGrants } from "@/lib/grants";
import { UserError } from "@/lib/action-result";

// Someone who can fix anyone's access. The workspace must never run out of them.
function isAccessManager(permissions: string | null | undefined) {
  return coversGrants(parseGrants(permissions), { "member.update": "all", "role.update": "all" });
}

type Change = { userId: string; permissions: string | null | undefined } | { roleId: string; permissions: string };
type Person = { id: string; role: { id: string; permissions: string } | null };

// Whether changing one member's or one role's permissions leaves nobody able to
// manage members and roles, when somebody could before.
export function removesLastAccessManager(users: Person[], change: Change) {
  if (isAccessManager(change.permissions)) return false;
  const managers = users.filter((u) => isAccessManager(u.role?.permissions));
  return managers.length > 0 && managers.every((u) => ("userId" in change ? u.id === change.userId : u.role?.id === change.roleId));
}

export async function assertAccessManagerRemains(change: Change) {
  const users = await prisma.user.findMany({ select: { id: true, role: { select: { id: true, permissions: true } } } });
  if (removesLastAccessManager(users, change)) {
    throw new UserError("This would leave nobody who can manage members and roles. Give someone else that access first");
  }
}
