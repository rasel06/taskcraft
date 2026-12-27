import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { parseGrants, type ActionKey, type Scope } from "@/lib/grants";

// The one place that decides who may do what. Every rule is a Prisma filter:
// lists use the filter directly and single-record checks ask whether the record
// matches it, so the two can't disagree.

export type PolicyUser = { id: string; role?: { permissions: string } | null } | null | undefined;

const NOTHING = { id: { in: [] as string[] } };

function scopeOf(user: PolicyUser, key: ActionKey): Scope | undefined {
  return user ? parseGrants(user.role?.permissions)[key] : undefined;
}

// Whether the role allows an action on anything at all. Enough for workspace-wide
// actions and for showing a menu; a specific record still needs isAllowed().
export function hasGrant(user: PolicyUser, key: ActionKey): boolean {
  return scopeOf(user, key) !== undefined;
}

// Which actions on a workspace-wide list the role allows, for showing the matching controls.
export function statusAccess(user: PolicyUser, resource: "project_status" | "issue_status" | "issue_label" | "issue_template") {
  return {
    create: hasGrant(user, `${resource}.create`),
    update: hasGrant(user, `${resource}.update`),
    delete: hasGrant(user, `${resource}.delete`),
  };
}
export type StatusAccess = ReturnType<typeof statusAccess>;

function teamsInScope(user: PolicyUser, key: ActionKey): Prisma.TeamWhereInput {
  const scope = scopeOf(user, key);
  if (!user || !scope) return NOTHING;
  if (scope === "all") return {};
  const own: Prisma.TeamWhereInput = { leadId: user.id };
  return scope === "own" ? own : { OR: [own, { members: { some: { userId: user.id } } }] };
}

function projectsInScope(user: PolicyUser, key: ActionKey): Prisma.ProjectWhereInput {
  const scope = scopeOf(user, key);
  if (!user || !scope) return NOTHING;
  if (scope === "all") return {};
  // The lead may see and edit a project they didn't create. Anything else, such
  // as deleting it, is the creator's alone unless the role grants a wider scope.
  const own: Prisma.ProjectWhereInput =
    key === "project.read" || key === "project.update" ? { OR: [{ creatorId: user.id }, { leadId: user.id }] } : { creatorId: user.id };
  if (scope === "own") return own;
  // A draft is only for its creator, its lead and the members they added.
  const inTeam: Prisma.ProjectWhereInput = {
    team: { members: { some: { userId: user.id } } },
    OR: [{ isDraft: false }, { members: { some: { userId: user.id } } }],
  };
  return { OR: [own, inTeam] };
}

// Acting on something always requires being able to see it too.
export function teamWhere(
  user: PolicyUser,
  key: "team.read" | "team.update" | "team.manage_members" | "project.create" | "cycle.create" | "cycle.update" | "cycle.delete",
): Prisma.TeamWhereInput {
  return { AND: [teamsInScope(user, "team.read"), teamsInScope(user, key)] };
}

export function projectWhere(
  user: PolicyUser,
  key:
    | "project.read"
    | "project.update"
    | "project.delete"
    | "milestone.create"
    | "milestone.update"
    | "milestone.delete"
    | "issue.create"
    | "comment.create",
): Prisma.ProjectWhereInput {
  return { AND: [projectsInScope(user, "project.read"), projectsInScope(user, key)] };
}

export function issueWhere(user: PolicyUser, key: "issue.update" | "issue.delete"): Prisma.IssueWhereInput {
  const scope = scopeOf(user, key);
  if (!user || !scope) return NOTHING;
  const visible: Prisma.IssueWhereInput = { project: projectWhere(user, "project.read") };
  if (scope === "all") return visible;

  const own: Prisma.IssueWhereInput[] = [
    { project: { leadId: user.id } },
    { project: { team: { leadId: user.id } } },
    // The creator, until anyone else (deleted users included) joins the discussion.
    { creatorId: user.id, comments: { none: { OR: [{ userId: null }, { userId: { not: user.id } }] } } },
  ];
  const inTeam: Prisma.IssueWhereInput = { project: { team: { members: { some: { userId: user.id } } } } };
  return { AND: [visible, { OR: scope === "own" ? own : [...own, inTeam] }] };
}

// Deleted issues, which whoever may delete issues can restore or delete for good.
// For "own" that is what they deleted themselves, and projects or teams they lead.
export function trashWhere(user: PolicyUser): Prisma.TrashedIssueWhereInput {
  const scope = scopeOf(user, "issue.delete");
  if (!user || !scope) return NOTHING;
  const visible: Prisma.TrashedIssueWhereInput = { project: projectWhere(user, "project.read") };
  if (scope === "all") return visible;
  const own: Prisma.TrashedIssueWhereInput[] = [
    { deletedById: user.id },
    { project: { leadId: user.id } },
    { project: { team: { leadId: user.id } } },
  ];
  const inTeam: Prisma.TrashedIssueWhereInput = { project: { team: { members: { some: { userId: user.id } } } } };
  return { AND: [visible, { OR: scope === "own" ? own : [...own, inTeam] }] };
}

export function commentWhere(user: PolicyUser, key: "comment.update" | "comment.delete"): Prisma.IssueCommentWhereInput {
  const scope = scopeOf(user, key);
  if (!user || !scope) return NOTHING;
  const visible: Prisma.IssueCommentWhereInput = { issue: { project: projectWhere(user, "project.read") } };
  if (scope === "all") return visible;
  const own: Prisma.IssueCommentWhereInput = { userId: user.id };
  const inTeam: Prisma.IssueCommentWhereInput = { issue: { project: { team: { members: { some: { userId: user.id } } } } } };
  return { AND: [visible, scope === "own" ? own : { OR: [own, inTeam] }] };
}

type WorkspaceAction = Extract<
  ActionKey,
  | "team.create"
  | `member.${string}`
  | `role.${string}`
  | `project_status.${string}`
  | `issue_status.${string}`
  | `issue_label.${string}`
  | `issue_template.${string}`
  | `response_limit.${string}`
  | `audit_log.${string}`
>;

// What each action is checked against. Creating is checked against the parent.
type TargetIdName = {
  [K in Exclude<ActionKey, WorkspaceAction>]: K extends "project.create" | "cycle.create" | `team.${string}`
    ? "teamId"
    : K extends `project.${string}` | "milestone.create" | "issue.create"
      ? "projectId"
      : K extends `milestone.${string}`
        ? "milestoneId"
        : K extends `cycle.${string}`
          ? "cycleId"
          : K extends "comment.create" | `issue.${string}`
            ? "issueId"
            : "commentId";
};

export type AccessRequest =
  | { [K in keyof TargetIdName]: { action: K } & Record<TargetIdName[K], string> }[keyof TargetIdName]
  | { action: WorkspaceAction };

export async function isAllowed(user: PolicyUser, request: AccessRequest): Promise<boolean> {
  // Skips the query, and denies signed-out users and roles without the grant.
  if (!hasGrant(user, request.action)) return false;

  switch (request.action) {
    case "team.read":
    case "team.update":
    case "team.manage_members":
    case "project.create":
    case "cycle.create":
      return (await prisma.team.count({ where: { id: request.teamId, AND: teamWhere(user, request.action) } })) > 0;
    case "project.read":
    case "project.update":
    case "project.delete":
    case "milestone.create":
    case "issue.create":
      return (await prisma.project.count({ where: { id: request.projectId, AND: projectWhere(user, request.action) } })) > 0;
    case "milestone.update":
    case "milestone.delete":
      return (await prisma.milestone.count({ where: { id: request.milestoneId, project: projectWhere(user, request.action) } })) > 0;
    case "cycle.update":
    case "cycle.delete":
      return (await prisma.cycle.count({ where: { id: request.cycleId, team: teamWhere(user, request.action) } })) > 0;
    case "comment.create":
      return (await prisma.issue.count({ where: { id: request.issueId, project: projectWhere(user, request.action) } })) > 0;
    case "issue.update":
    case "issue.delete":
      return (await prisma.issue.count({ where: { id: request.issueId, AND: issueWhere(user, request.action) } })) > 0;
    case "comment.update":
    case "comment.delete":
      return (await prisma.issueComment.count({ where: { id: request.commentId, AND: commentWhere(user, request.action) } })) > 0;
    default:
      // Workspace-wide actions have no record to check: holding the grant is enough.
      return true;
  }
}
