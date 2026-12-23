import Link from "next/link";
import { Users } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { hasGrant } from "@/lib/policy";
import { RESOURCES, coversGrants, isLockedRole, parseGrants } from "@/lib/grants";
import { PRESET_DESCRIPTIONS, RESOURCE_GROUPS, matchingPreset, summarizeResource } from "@/lib/grant-labels";
import { getWorkspaceRoles } from "@/lib/data";
import { AccessDenied } from "@/components/shared/access-denied";
import { RoleFormDialog } from "@/components/settings/role-form-dialog";
import { DeleteRoleDialog } from "@/components/settings/delete-role-dialog";

export default async function RolesPage() {
  const currentUser = await getCurrentUser();
  if (!hasGrant(currentUser, "role.read")) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-sm font-semibold text-foreground">Roles</h1>
        <AccessDenied message="You don't have permission to see roles." />
      </div>
    );
  }

  const roles = await getWorkspaceRoles();
  const held = parseGrants(currentUser?.role?.permissions);
  const canUpdate = hasGrant(currentUser, "role.update");
  const canDelete = hasGrant(currentUser, "role.delete");

  return (
    <div className="flex max-w-3xl flex-col gap-4">
      <div className="flex items-start justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-sm font-semibold text-foreground">Roles</h1>
          <p className="text-sm text-muted-foreground">
            A role decides what people can see and do.
            {hasGrant(currentUser, "member.read") && (
              <>
                {" "}
                To change someone&apos;s role, go to{" "}
                <Link href="/members" className="font-medium text-primary-soft-text hover:underline">
                  Members
                </Link>
                .
              </>
            )}
          </p>
        </div>
        {hasGrant(currentUser, "role.create") && <RoleFormDialog held={held} />}
      </div>
      <ul className="flex flex-col gap-3">
        {roles.map((r) => {
          const grants = parseGrants(r.permissions);
          const locked = isLockedRole(r);
          const withinOwn = coversGrants(held, grants);
          const preset = matchingPreset(grants);
          const memberCount = r._count.users;
          const summary = RESOURCE_GROUPS.flatMap((g) => g.resources).flatMap((resource) => {
            const text = summarizeResource(resource, grants);
            return text ? [{ resource, text }] : [];
          });
          return (
            <li key={r.id} className="rounded-md border border-border">
              <div className="flex items-start gap-3 px-4 py-3">
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-medium text-foreground">{r.name}</h2>
                    {r.isSystem && <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] text-muted-foreground">Built-in</span>}
                    <span className="flex items-center gap-1 text-xs text-muted-foreground">
                      <Users className="h-3.5 w-3.5" />
                      {memberCount === 0 ? "Nobody yet" : memberCount === 1 ? "1 person" : `${memberCount} people`}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {locked ? "Can do everything, everywhere. This role can't be changed." : preset ? PRESET_DESCRIPTIONS[preset] : "Custom permissions"}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {canUpdate && withinOwn && !locked && <RoleFormDialog role={{ id: r.id, name: r.name, grants, memberCount }} held={held} />}
                  {canDelete && withinOwn && !r.isSystem && <DeleteRoleDialog roleId={r.id} name={r.name} memberCount={memberCount} />}
                  {(canUpdate || canDelete) && !withinOwn && !locked && (
                    <span className="text-xs text-faint-foreground">Has more access than you</span>
                  )}
                </div>
              </div>
              {!locked && (
                <dl className="grid gap-x-4 gap-y-1.5 border-t border-border px-4 py-3 text-xs sm:grid-cols-[9rem_1fr]">
                  {summary.length === 0 && <div className="text-faint-foreground sm:col-span-2">This role can&apos;t see or do anything yet.</div>}
                  {summary.map(({ resource, text }) => (
                    <div key={resource} className="sm:contents">
                      <dt className="font-medium text-foreground">{RESOURCES[resource].label}</dt>
                      <dd className="text-muted-foreground">{text}</dd>
                    </div>
                  ))}
                </dl>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
