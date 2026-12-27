// Everything the audit log records, and how it is worded on the Audit log page.

export const AUDIT_GROUPS = {
  access: "Sign-in and passwords",
  members: "Members",
  roles: "Roles",
  teams: "Teams and project leads",
  deleted: "Deletions",
} as const;

export type AuditGroup = keyof typeof AUDIT_GROUPS;

export const AUDIT_ACTIONS = {
  "login.succeeded": { label: "Signed in", group: "access" },
  "login.failed": { label: "Wrong password entered", group: "access" },
  "login.locked": { label: "Account locked", group: "access" },
  "password.changed": { label: "Changed own password", group: "access" },
  "password.reset": { label: "Reset a password", group: "access" },
  "member.unlocked": { label: "Unlocked an account", group: "access" },
  "member.created": { label: "Added a member", group: "members" },
  "member.updated": { label: "Edited a member", group: "members" },
  "member.deleted": { label: "Deleted a member", group: "members" },
  "role.created": { label: "Created a role", group: "roles" },
  "role.updated": { label: "Edited a role", group: "roles" },
  "role.deleted": { label: "Deleted a role", group: "roles" },
  "team.created": { label: "Created a team", group: "teams" },
  "team.updated": { label: "Edited a team", group: "teams" },
  "team.member_added": { label: "Added to a team", group: "teams" },
  "team.member_removed": { label: "Removed from a team", group: "teams" },
  "project.lead_changed": { label: "Changed a project lead", group: "teams" },
  "project.deleted": { label: "Deleted a project", group: "deleted" },
  "issue.deleted": { label: "Deleted an issue", group: "deleted" },
  "issue.restored": { label: "Restored an issue", group: "deleted" },
  "issue.purged": { label: "Deleted an issue for good", group: "deleted" },
  "comment.deleted": { label: "Deleted a comment", group: "deleted" },
  "milestone.deleted": { label: "Deleted a milestone", group: "deleted" },
  "cycle.deleted": { label: "Deleted a cycle", group: "deleted" },
  "status.deleted": { label: "Deleted a status", group: "deleted" },
  "label.deleted": { label: "Deleted a label", group: "deleted" },
  "template.deleted": { label: "Deleted an issue template", group: "deleted" },
} as const satisfies Record<string, { label: string; group: AuditGroup }>;

export type AuditAction = keyof typeof AUDIT_ACTIONS;

export interface AuditChange {
  field: string;
  from?: string | null;
  to?: string | null;
}

// Deleting a member or a role is also a deletion, whichever group it is listed under.
export function actionsInGroup(group: AuditGroup): AuditAction[] {
  return (Object.keys(AUDIT_ACTIONS) as AuditAction[]).filter(
    (action) => AUDIT_ACTIONS[action].group === group || (group === "deleted" && action.endsWith(".deleted")),
  );
}
