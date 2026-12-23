import { getCurrentUser } from "@/lib/auth";
import { hasGrant } from "@/lib/policy";
import { coversGrants, isLockedRole, parseGrants } from "@/lib/grants";
import { describeGrants, matchingPreset } from "@/lib/grant-labels";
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
    <div className="flex max-w-4xl flex-col gap-4">
      <div className="flex items-center justify-between">
        <h1 className="text-sm font-semibold text-foreground">Roles</h1>
        {hasGrant(currentUser, "role.create") && <RoleFormDialog held={held} />}
      </div>
      <ul className="flex flex-col gap-2">
        {roles.map((r) => {
          const grants = parseGrants(r.permissions);
          const locked = isLockedRole(r);
          const withinOwn = coversGrants(held, grants);
          const preset = matchingPreset(grants);
          const summary = describeGrants(grants);
          return (
            <li key={r.id} className="flex flex-col gap-2 rounded-md border border-border px-3 py-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-foreground">{r.name}</span>
                {r.isSystem && (
                  <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] text-muted-foreground">Built-in</span>
                )}
                {preset && preset !== r.name && (
                  <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] text-muted-foreground">Same as {preset} preset</span>
                )}
                <span className="text-xs text-faint-foreground">
                  {r._count.users} member{r._count.users === 1 ? "" : "s"}
                </span>
                <div className="ml-auto flex items-center gap-2.5">
                  {locked && <span className="text-xs text-faint-foreground">Always has every permission</span>}
                  {canUpdate && withinOwn && !locked && <RoleFormDialog role={{ id: r.id, name: r.name, grants }} held={held} />}
                  {canDelete && withinOwn && !r.isSystem && <DeleteRoleDialog roleId={r.id} name={r.name} />}
                </div>
              </div>
              {summary.length === 0 ? (
                <span className="text-xs text-faint-foreground">No permissions</span>
              ) : (
                !locked && (
                  <dl className="grid gap-x-4 gap-y-1 text-xs sm:grid-cols-[9rem_1fr]">
                    {summary.map((entry) => (
                      <div key={entry.label} className="contents">
                        <dt className="text-muted-foreground">{entry.label}</dt>
                        <dd className="text-foreground">{entry.actions.join(" · ")}</dd>
                      </div>
                    ))}
                  </dl>
                )
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
