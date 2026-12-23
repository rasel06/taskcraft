import { PRESETS, RESOURCES, serializeGrants, type ActionKey, type Grants, type Resource, type Scope } from "@/lib/grants";

export const SCOPE_LABELS: Record<Scope, string> = { own: "Own", member: "Member", all: "All" };

export const ACTION_LABELS: Record<string, string> = {
  create: "Create",
  read: "Read",
  update: "Update",
  delete: "Delete",
  manage_members: "Manage members",
  reset_password: "Reset password",
};

export function matchingPreset(grants: Grants): string | undefined {
  const wanted = serializeGrants(grants);
  return PRESETS.find((p) => serializeGrants(p.grants) === wanted)?.name;
}

// What a role allows, one entry per resource it can do anything with.
export function describeGrants(grants: Grants): { label: string; actions: string[] }[] {
  return (Object.keys(RESOURCES) as Resource[])
    .map((resource) => ({
      label: RESOURCES[resource].label,
      actions: Object.keys(RESOURCES[resource].actions).flatMap((action) => {
        const scope = grants[`${resource}.${action}` as ActionKey];
        return scope ? [`${ACTION_LABELS[action]}: ${SCOPE_LABELS[scope]}`] : [];
      }),
    }))
    .filter((entry) => entry.actions.length > 0);
}
