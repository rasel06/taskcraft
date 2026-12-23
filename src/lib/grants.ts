// Role grants: which action a role allows, and on which records.
//
// A grant is stored in WorkspaceRole.permissions as `resource.action:scope`,
// comma-separated, e.g. "issue.update:own". Anything missing, unknown or with a
// scope the action doesn't offer grants nothing. src/lib/policy.ts turns grants
// into database filters. No server imports here: the role editor uses this too.

// Weakest to strongest; each scope includes the ones before it.
export const SCOPES = ["own", "member", "all"] as const;
export type Scope = (typeof SCOPES)[number];

const EVERY: readonly Scope[] = SCOPES;
const IN_TEAM: readonly Scope[] = ["member", "all"];
const OWN: readonly Scope[] = ["own"];
const WORKSPACE: readonly Scope[] = ["all"];

// "Member" always means any member of the record's team. `own` says whether records
// can belong to someone; src/lib/grant-labels.ts describes what that covers.
export const RESOURCES = {
  project: {
    label: "Projects",
    own: true,
    actions: { create: IN_TEAM, read: EVERY, update: EVERY, delete: EVERY },
  },
  milestone: {
    label: "Milestones",
    own: true,
    actions: { create: EVERY, update: EVERY, delete: EVERY },
  },
  issue: {
    label: "Issues",
    own: true,
    actions: { create: IN_TEAM, update: EVERY, delete: EVERY },
  },
  comment: {
    label: "Comments",
    own: true,
    actions: { create: IN_TEAM, update: OWN, delete: EVERY },
  },
  team: {
    label: "Teams",
    own: true,
    actions: { create: WORKSPACE, read: EVERY, update: EVERY, manage_members: EVERY },
  },
  cycle: {
    label: "Cycles",
    own: true,
    actions: { create: EVERY, update: EVERY, delete: EVERY },
  },
  member: {
    label: "Workspace members",
    own: false,
    actions: { create: WORKSPACE, read: WORKSPACE, update: WORKSPACE, delete: WORKSPACE, reset_password: WORKSPACE },
  },
  role: {
    label: "Roles",
    own: false,
    actions: { create: WORKSPACE, read: WORKSPACE, update: WORKSPACE, delete: WORKSPACE },
  },
  project_status: {
    label: "Project statuses",
    own: false,
    actions: { create: WORKSPACE, update: WORKSPACE, delete: WORKSPACE },
  },
  issue_status: {
    label: "Issue statuses",
    own: false,
    actions: { create: WORKSPACE, update: WORKSPACE, delete: WORKSPACE },
  },
  issue_label: {
    label: "Issue labels",
    own: false,
    actions: { create: WORKSPACE, update: WORKSPACE, delete: WORKSPACE },
  },
  issue_template: {
    label: "Issue templates",
    own: false,
    actions: { create: WORKSPACE, update: WORKSPACE, delete: WORKSPACE },
  },
  response_limit: {
    label: "SLAs",
    own: false,
    actions: { update: WORKSPACE },
  },
  audit_log: {
    label: "Audit log",
    own: false,
    actions: { read: WORKSPACE },
  },
} as const;

export type Resource = keyof typeof RESOURCES;
export type ActionKey = { [R in Resource]: `${R}.${Extract<keyof (typeof RESOURCES)[R]["actions"], string>}` }[Resource];
export type Grants = Partial<Record<ActionKey, Scope>>;

const ACTION_SCOPES = new Map<string, readonly Scope[]>(
  Object.entries(RESOURCES).flatMap(([resource, def]) =>
    Object.entries(def.actions).map(([action, scopes]) => [`${resource}.${action}`, scopes] as const),
  ),
);

export const ACTION_KEYS = [...ACTION_SCOPES.keys()] as ActionKey[];

export function allowedScopes(key: ActionKey): readonly Scope[] {
  return ACTION_SCOPES.get(key) ?? [];
}

function includesScope(held: Scope | undefined, needed: Scope) {
  return held !== undefined && SCOPES.indexOf(held) >= SCOPES.indexOf(needed);
}

export function parseGrants(csv: string | null | undefined): Grants {
  const grants: Grants = {};
  for (const entry of (csv ?? "").split(",")) {
    const [key, scope, ...extra] = entry.trim().split(":") as [ActionKey, Scope, ...string[]];
    if (extra.length > 0 || !allowedScopes(key).includes(scope)) continue;
    if (!includesScope(grants[key], scope)) grants[key] = scope;
  }
  return grants;
}

export function serializeGrants(grants: Grants): string {
  return ACTION_KEYS.filter((key) => grants[key] && allowedScopes(key).includes(grants[key]))
    .map((key) => `${key}:${grants[key]}`)
    .join(",");
}

// True when `held` covers everything in `needed`. Nobody may hand out, or take
// over an account or role with, more access than their own.
export function coversGrants(held: Grants, needed: Grants): boolean {
  return ACTION_KEYS.every((key) => needed[key] === undefined || includesScope(held[key], needed[key]));
}

export const ADMIN_GRANTS: Grants = Object.fromEntries(ACTION_KEYS.map((key) => [key, allowedScopes(key).at(-1)]));

export const MEMBER_GRANTS: Grants = {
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

// Sees their own teams' work without changing any of it.
export const VIEWER_GRANTS: Grants = { "project.read": "member", "team.read": "member" };

// Runs everything in their own teams, but projects are still deleted by their creator.
export const MANAGER_GRANTS: Grants = {
  ...MEMBER_GRANTS,
  "project.create": "member",
  "project.update": "member",
  "milestone.delete": "member",
  "issue.update": "member",
  "issue.delete": "member",
  "comment.delete": "member",
  "team.update": "member",
  "team.manage_members": "member",
  "cycle.delete": "member",
};

export const PRESETS = [
  { name: "Viewer", grants: VIEWER_GRANTS },
  { name: "Member", grants: MEMBER_GRANTS },
  { name: "Manager", grants: MANAGER_GRANTS },
  { name: "Admin", grants: ADMIN_GRANTS },
] as const;

// Acting on something requires seeing it, so these reads go with each resource.
const REQUIRED_READS: Partial<Record<Resource, ActionKey[]>> = {
  project: ["project.read"],
  milestone: ["project.read"],
  issue: ["project.read"],
  comment: ["project.read"],
  team: ["team.read"],
  cycle: ["team.read"],
  member: ["member.read"],
  role: ["role.read"],
};

function requiredReads(key: ActionKey): ActionKey[] {
  // Creating a project also means picking its team.
  if (key === "project.create") return ["project.read", "team.read"];
  return (REQUIRED_READS[key.split(".")[0] as Resource] ?? []).filter((read) => read !== key);
}

// Adds or widens the read grants that the other grants depend on.
export function withRequiredReads(grants: Grants): Grants {
  const result = { ...grants };
  for (const key of ACTION_KEYS) {
    const scope = grants[key];
    if (!scope) continue;
    for (const read of requiredReads(key)) {
      if (!includesScope(result[read], scope)) result[read] = scope;
    }
  }
  return result;
}

// Changes one action, or clears it when no scope is given. Widening an action
// widens the reads it needs; narrowing a read narrows whatever depends on it.
export function setGrant(grants: Grants, key: ActionKey, scope: Scope | undefined): Grants {
  const result = { ...grants, [key]: scope };
  if (!scope) delete result[key];
  for (const dependent of ACTION_KEYS) {
    const held = result[dependent];
    if (!held || !requiredReads(dependent).includes(key) || includesScope(scope, held)) continue;
    if (scope && allowedScopes(dependent).includes(scope)) result[dependent] = scope;
    else delete result[dependent];
  }
  return withRequiredReads(result);
}

// The built-in Admin role always keeps every permission.
export function isLockedRole(role: { name: string; isSystem: boolean }) {
  return role.isSystem && role.name === "Admin";
}
