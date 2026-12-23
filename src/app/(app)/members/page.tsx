import { Users } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { hasGrant } from "@/lib/policy";
import { coversGrants, parseGrants } from "@/lib/grants";
import { getWorkspaceRoles } from "@/lib/data";
import { AccessDenied } from "@/components/shared/access-denied";
import { InviteMemberDialog } from "@/components/settings/invite-member-dialog";
import { MembersTable } from "@/components/settings/members-table";

export default async function MembersPage() {
  const currentUser = await getCurrentUser();
  if (!hasGrant(currentUser, "member.read")) {
    return (
      <div className="flex flex-1 flex-col overflow-hidden">
        <header className="flex items-center gap-2 border-b border-border px-5 py-3">
          <Users className="h-4 w-4 text-muted-foreground" />
          <h1 className="text-sm font-semibold text-foreground">Members</h1>
        </header>
        <div className="p-4 sm:p-6">
          <AccessDenied message="You don't have permission to see members." />
        </div>
      </div>
    );
  }

  const [users, workspaceRoles] = await Promise.all([
    prisma.user.findMany({
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        email: true,
        bankId: true,
        fileNumber: true,
        mobile: true,
        avatarUrl: true,
        lockedUntil: true,
        role: { select: { id: true, name: true, permissions: true } },
        teamMemberships: { include: { team: { select: { identifier: true } } } },
      },
    }),
    getWorkspaceRoles(),
  ]);

  // Nobody manages someone with more access than their own, or hands it out.
  const held = parseGrants(currentUser?.role?.permissions);
  const withinOwn = (role: { permissions: string } | null) => coversGrants(held, parseGrants(role?.permissions));
  const roles = workspaceRoles.map((r) => ({ id: r.id, name: r.name, assignable: withinOwn(r) }));
  const now = new Date();
  const members = users.map(({ role, lockedUntil, ...user }) => {
    const manageable = withinOwn(role);
    return {
      ...user,
      locked: !!lockedUntil && lockedUntil > now,
      role: role && { id: role.id, name: role.name },
      canUpdate: manageable && hasGrant(currentUser, "member.update"),
      canResetPassword: manageable && hasGrant(currentUser, "member.reset_password"),
      canDelete: manageable && user.id !== currentUser?.id && hasGrant(currentUser, "member.delete"),
    };
  });

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <header className="flex items-center gap-2 border-b border-border px-5 py-3">
        <Users className="h-4 w-4 text-muted-foreground" />
        <h1 className="flex-1 text-sm font-semibold text-foreground">Members</h1>
        {hasGrant(currentUser, "member.create") && <InviteMemberDialog roles={roles.filter((r) => r.assignable)} />}
      </header>
      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <MembersTable members={members} roles={roles} />
      </div>
    </div>
  );
}
