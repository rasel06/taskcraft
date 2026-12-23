import { ACTION_KEYS, PRESETS, RESOURCES, serializeGrants, type ActionKey, type Grants, type Resource, type Scope } from "@/lib/grants";

// Everyday wording for roles, shared by the role list and the role editor.

export const SCOPE_LABELS: Record<Scope, string> = { own: "Own", member: "Member", all: "All" };

const ACTION_LABELS: Record<string, string> = {
  create: "Create",
  read: "View",
  update: "Edit",
  delete: "Delete",
  manage_members: "Add and remove members",
  reset_password: "Reset passwords",
};

export const RESOURCE_GROUPS: { title: string; resources: Resource[] }[] = [
  { title: "Everyday work", resources: ["project", "issue", "comment", "milestone", "cycle", "team"] },
  { title: "Administration", resources: ["member", "role", "project_status", "issue_status", "issue_label", "issue_template", "response_limit", "audit_log"] },
];

export const PRESET_DESCRIPTIONS: Record<(typeof PRESETS)[number]["name"], string> = {
  Viewer: "Looks at their teams' work without changing it",
  Member: "Does everyday work in their teams",
  Manager: "Runs the projects and people in their teams",
  Admin: "Can do everything, everywhere",
};

// What "Own" covers, which differs from action to action.
const OWN_TEXT: Partial<Record<ActionKey, string>> & Partial<Record<Resource, string>> = {
  "project.delete": "Only projects they created",
  project: "Only projects they created or lead",
  milestone: "Only in projects they created",
  issue: "Issues they created, until someone else comments, and issues in projects or teams they lead",
  comment: "Only comments they wrote",
  team: "Only teams they lead",
  cycle: "Only in teams they lead",
};

// The same, short enough for a summary. Anything not listed is "their own".
const OWN_SUMMARY: Partial<Record<Resource, string>> = {
  milestone: "in projects they created",
  cycle: "in teams they lead",
  team: "in teams they lead",
};

function split(key: ActionKey) {
  return key.split(".") as [Resource, string];
}

export function actionLabel(key: ActionKey) {
  return ACTION_LABELS[split(key)[1]];
}

// The full name of an action, for screen readers and messages.
export function actionName(key: ActionKey) {
  return `${actionLabel(key)}: ${RESOURCES[split(key)[0]].label}`;
}

// One sentence on what the chosen scope means for this action.
export function explainGrant(key: ActionKey, scope: Scope | undefined) {
  const [resource] = split(key);
  if (!scope) return "Not allowed";
  if (scope === "own") return OWN_TEXT[key] ?? OWN_TEXT[resource] ?? "Only their own";
  if (scope === "member") return "Anything in teams they belong to";
  return "Everything in the workspace";
}

export function matchingPreset(grants: Grants): (typeof PRESETS)[number]["name"] | undefined {
  const wanted = serializeGrants(grants);
  return PRESETS.find((p) => serializeGrants(p.grants) === wanted)?.name;
}

export function actionsOf(resource: Resource): ActionKey[] {
  return ACTION_KEYS.filter((key) => split(key)[0] === resource);
}

const list = new Intl.ListFormat("en", { type: "conjunction" });

// e.g. "View and create in their teams; edit and delete their own". Null when
// the role can't do anything with this resource.
export function summarizeResource(resource: Resource, grants: Grants): string | null {
  const held = actionsOf(resource).filter((key) => grants[key]);
  if (held.length === 0) return null;
  const workspaceOnly = RESOURCES[resource].own === false;
  const parts = (["all", "member", "own"] as const).flatMap((scope) => {
    const actions = held.filter((key) => grants[key] === scope).map((key) => (split(key)[1] === "manage_members" ? "manage members" : actionLabel(key).toLowerCase()));
    if (actions.length === 0) return [];
    const where = workspaceOnly ? "" : { all: " everywhere", member: " in their teams", own: ` ${OWN_SUMMARY[resource] ?? "their own"}` }[scope];
    return [`${list.format(actions)}${where}`];
  });
  const text = parts.join("; ");
  return text[0].toUpperCase() + text.slice(1);
}
