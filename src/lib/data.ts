import { isSqlite, prisma } from "@/lib/prisma";
import { issueWhere, projectWhere, statusAccess, teamWhere } from "@/lib/policy";
import { parseIssueAttachments } from "@/lib/attachments";
import { toDay } from "@/lib/due-dates";
import { withoutCreator } from "@/lib/project-members";
import {
  DEFAULT_ISSUE_STATUS_PRESETS,
  DEFAULT_PROJECT_STATUSES,
  isClosedCategory,
  isProjectStatusCategory,
  issueStanding,
  issueStandings,
  percentDone,
  progressOf,
  statusLookup,
  type IssueStatusDef,
  type IssueStatusPresetDef,
  type IssueStanding,
  type ProjectStatusDef,
} from "@/lib/project-status";
import type { TeamWithProjects, UserLite, ProjectOverview, ProjectSetup, CycleOverview, CycleStatus } from "@/lib/types";
import type { IssueLink, IssueLinks, IssueView } from "@/lib/issue-view";
import type { IssueOptions } from "@/lib/labels";
import { setupFromRow, type SavedFilterDef } from "@/lib/saved-filters";

type AuthUser = { id: string; role?: { permissions: string } | null } | null;

function issueInclude(currentUserId?: string) {
  return {
    assignees: { select: { user: { select: { id: true, name: true, avatarUrl: true } } } },
    milestone: { select: { name: true } },
    project: { select: { name: true, team: { select: { identifier: true, id: true } } } },
    _count: { select: { comments: true } },
    comments: { orderBy: { createdAt: "desc" as const }, take: 1, select: { userId: true, createdAt: true } },
    lastViews: currentUserId ? { where: { userId: currentUserId }, select: { viewedAt: true } } : false,
  } as const;
}

type RawIssue = {
  id: string;
  title: string;
  status: string;
  progress: number | null;
  priority: string;
  labels: string;
  attachments: string;
  createdAt: Date;
  projectId: string;
  cycleId: string | null;
  dueDate: Date | null;
  parentId: string | null;
  assignees: { user: { id: string; name: string; avatarUrl: string | null } }[];
  milestoneId: string | null;
  milestone: { name: string } | null;
  project: { name: string; team: { identifier: string; id: string } };
  _count: { comments: number };
  comments: { userId: string | null; createdAt: Date }[];
  lastViews?: { viewedAt: Date }[] | false;
};

async function toIssueViews(issues: RawIssue[], user: AuthUser): Promise<IssueView[]> {
  const ids = issues.map((i) => i.id);
  const [subtasks, blocks] = await Promise.all([
    prisma.issue.findMany({ where: { parentId: { in: ids } }, select: { parentId: true, projectId: true, status: true, progress: true } }),
    prisma.issueBlock.findMany({
      where: { blockedId: { in: ids } },
      orderBy: { blockerId: "asc" },
      select: { blockedId: true, blocker: { select: { id: true, projectId: true, status: true } } },
    }),
  ]);
  const [editable, statusOf, limits] = await Promise.all([
    prisma.issue.findMany({
      where: { id: { in: ids }, AND: issueWhere(user, "issue.update") },
      select: { id: true },
    }),
    getIssueStatusLookup([...issues, ...blocks.map((b) => b.blocker)].map((i) => i.projectId)),
    getResponseLimits(),
  ]);
  const isClosed = (projectId: string, status: string) => isClosedCategory(statusOf(projectId, status)?.category ?? "");
  const editableIds = new Set(editable.map((i) => i.id));
  const quiet = await getQuietIssues(
    issues.filter((i) => limits[i.priority] && !isClosed(i.projectId, i.status)),
    limits,
  );
  const subtasksOf = new Map<string, typeof subtasks>();
  for (const s of subtasks) subtasksOf.set(s.parentId!, [...(subtasksOf.get(s.parentId!) ?? []), s]);
  const openBlockers = new Map<string, string[]>();
  for (const { blockedId, blocker } of blocks) {
    if (!isClosed(blocker.projectId, blocker.status)) openBlockers.set(blockedId, [...(openBlockers.get(blockedId) ?? []), blocker.id]);
  }
  return issues.map((i) => {
    const subtasks = subtasksOf.get(i.id) ?? [];
    const closed = isClosed(i.projectId, i.status);
    return {
      ...toIssueView(i, editableIds.has(i.id), user?.id),
      ...issueStanding(i, (status) => statusOf(i.projectId, status), subtasks),
      subtasks: subtasks.length > 0 ? { done: subtasks.filter((s) => isClosed(s.projectId, s.status)).length, total: subtasks.length } : null,
      blockedBy: closed ? [] : (openBlockers.get(i.id) ?? []),
      closed,
      quiet: quiet.get(i.id) ?? null,
    };
  });
}

export async function getResponseLimits(): Promise<Record<string, number>> {
  const rows = await prisma.responseLimit.findMany();
  return Object.fromEntries(rows.map((r) => [r.priority, r.hours]));
}

// Which of these issues had no activity (changes or comments) for longer than allowed.
async function getQuietIssues(issues: { id: string; priority: string; createdAt: Date }[], limits: Record<string, number>) {
  const quiet = new Map<string, { hours: number; limit: number }>();
  if (issues.length === 0) return quiet;
  const latest = await prisma.issueActivity.groupBy({ by: ["issueId"], where: { issueId: { in: issues.map((i) => i.id) } }, _max: { createdAt: true } });
  const lastActivity = new Map(latest.map((row) => [row.issueId, row._max.createdAt]));
  for (const issue of issues) {
    const since = lastActivity.get(issue.id) ?? issue.createdAt;
    const hours = Math.floor((Date.now() - since.getTime()) / 3_600_000);
    if (hours >= limits[issue.priority]) quiet.set(issue.id, { hours, limit: limits[issue.priority] });
  }
  return quiet;
}

// What the issue forms offer: the shared labels and the templates.
export async function getIssueOptions(): Promise<IssueOptions> {
  const [labels, templates] = await Promise.all([
    prisma.issueLabel.findMany({ select: { id: true, name: true, color: true } }),
    prisma.issueTemplate.findMany({ select: { id: true, name: true, title: true, description: true, priority: true, labels: true } }),
  ]);
  const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
  return { labels: labels.sort(byName), templates: templates.sort(byName) };
}

// A person's own saved board filters.
export async function getSavedFilters(userId: string): Promise<SavedFilterDef[]> {
  const rows = await prisma.savedFilter.findMany({ where: { userId } });
  return rows.map((row) => ({ id: row.id, name: row.name, setup: setupFromRow(row) })).sort((a, b) => a.name.localeCompare(b.name));
}

// How many issues carry each label name.
export async function getLabelUsage(): Promise<Record<string, number>> {
  if (isSqlite) {
    const usage: Record<string, number> = {};
    for (const { labels } of await prisma.issue.findMany({ where: { labels: { not: "" } }, select: { labels: true } })) {
      for (const name of labels.split(",")) usage[name] = (usage[name] ?? 0) + 1;
    }
    return usage;
  }
  const rows = await prisma.$queryRaw<{ name: string; count: number }[]>`
    SELECT name, count(*)::int AS count FROM "Issue", unnest(string_to_array(labels, ',')) AS name GROUP BY name`;
  return Object.fromEntries(rows.map((r) => [r.name, r.count]));
}

function toIssueView(issue: RawIssue, canEdit: boolean, currentUserId?: string): Omit<IssueView, "category" | "share" | "closed" | "quiet" | "subtasks" | "blockedBy"> {
  const latestComment = issue.comments[0];
  const lastViewedAt = (issue.lastViews || undefined)?.[0]?.viewedAt ?? null;
  const hasNewDiscussion =
    !!latestComment &&
    latestComment.userId !== currentUserId &&
    (!lastViewedAt || latestComment.createdAt > lastViewedAt);

  return {
    id: issue.id,
    title: issue.title,
    status: issue.status,
    ownProgress: issue.progress,
    priority: issue.priority,
    labels: issue.labels,
    createdAt: issue.createdAt.toISOString(),
    projectId: issue.projectId,
    projectName: issue.project.name,
    teamIdentifier: issue.project.team.identifier,
    milestoneId: issue.milestoneId,
    milestoneName: issue.milestone?.name ?? null,
    cycleId: issue.cycleId,
    dueDate: toDay(issue.dueDate),
    parentId: issue.parentId,
    assignees: issue.assignees.map((a) => a.user),
    attachments: parseIssueAttachments(issue.attachments),
    commentCount: issue._count.comments,
    hasNewDiscussion,
    canEdit,
  };
}

function cycleStatus(startDate: Date, targetDate: Date): CycleStatus {
  const now = Date.now();
  if (now < startDate.getTime()) return "Upcoming";
  if (now > targetDate.getTime()) return "Completed";
  return "Active";
}

export async function getAssignedIssues(user: NonNullable<AuthUser>): Promise<IssueView[]> {
  const issues = await prisma.issue.findMany({
    where: { assignees: { some: { userId: user.id } }, project: projectWhere(user, "project.read") },
    orderBy: { updatedAt: "desc" },
    include: issueInclude(user.id),
  });
  return toIssueViews(issues, user);
}

export async function getProjectIssues(projectId: string, user: AuthUser): Promise<IssueView[]> {
  const issues = await prisma.issue.findMany({
    where: { projectId },
    orderBy: { createdAt: "desc" },
    include: issueInclude(user?.id),
  });
  return toIssueViews(issues, user);
}

const linkSelect = {
  id: true,
  title: true,
  status: true,
  projectId: true,
  assignees: { select: { user: { select: { id: true, name: true, avatarUrl: true } } } },
} as const;

// What an issue is linked to. Of issues the user can't open, only the id and
// whether they are closed.
export async function getIssueLinks(issueId: string, user: AuthUser): Promise<IssueLinks> {
  const issue = await prisma.issue.findUniqueOrThrow({
    where: { id: issueId },
    select: {
      parent: { select: linkSelect },
      subtasks: { select: linkSelect, orderBy: { number: "asc" } },
      blockedBy: { select: { blocker: { select: linkSelect } }, orderBy: { blockerId: "asc" } },
      blocking: { select: { blocked: { select: linkSelect } }, orderBy: { blockedId: "asc" } },
    },
  });
  const blockedBy = issue.blockedBy.map((b) => b.blocker);
  const blocking = issue.blocking.map((b) => b.blocked);
  const projectIds = [...new Set([...(issue.parent ? [issue.parent] : []), ...issue.subtasks, ...blockedBy, ...blocking].map((i) => i.projectId))];
  const [isClosed, readable] = await Promise.all([
    getClosedIssueStatusLookup(projectIds),
    prisma.project.findMany({ where: { id: { in: projectIds }, AND: projectWhere(user, "project.read") }, select: { id: true } }),
  ]);
  const readableIds = new Set(readable.map((p) => p.id));
  const toLink = (i: (typeof blockedBy)[number]): IssueLink => {
    const visible = readableIds.has(i.projectId);
    return {
      id: i.id,
      projectId: i.projectId,
      title: visible ? i.title : null,
      status: visible ? i.status : null,
      closed: isClosed(i.projectId, i.status),
      assignees: visible ? i.assignees.map((a) => a.user) : [],
    };
  };
  return {
    parent: issue.parent && toLink(issue.parent),
    subtasks: issue.subtasks.map(toLink),
    blockedBy: blockedBy.map(toLink),
    blocking: blocking.map(toLink),
  };
}

export async function getTeamIssues(teamId: string, user: AuthUser): Promise<IssueView[]> {
  const issues = await prisma.issue.findMany({
    where: { project: { teamId, AND: projectWhere(user, "project.read") } },
    orderBy: { createdAt: "desc" },
    include: issueInclude(user?.id),
  });
  return toIssueViews(issues, user);
}

export async function getVisibleProjects(user: AuthUser, { teamId, drafts = false }: { teamId?: string; drafts?: boolean } = {}) {
  const projects = await prisma.project.findMany({
    where: { teamId, isDraft: drafts ? undefined : false, AND: projectWhere(user, "project.read") },
    orderBy: { startDate: "asc" },
    include: {
      team: { select: { id: true, name: true, identifier: true, color: true, icon: true } },
      lead: { select: { id: true, name: true, avatarUrl: true } },
      members: { select: { userId: true } },
      _count: { select: { issues: true } },
    },
  });
  return projects;
}

export async function getProjectsOverview(
  user: AuthUser,
  options?: { teamId?: string; drafts?: boolean },
): Promise<ProjectOverview[]> {
  const projects = await getVisibleProjects(user, options);
  const listed = { in: projects.map((p) => p.id) };
  const [editable, deletable] = await Promise.all(
    (["project.update", "project.delete"] as const).map(async (key) => {
      const rows = await prisma.project.findMany({ where: { id: listed, AND: projectWhere(user, key) }, select: { id: true } });
      return new Set(rows.map((r) => r.id));
    }),
  );
  return projects.map((p) => ({
    id: p.id,
    name: p.name,
    description: p.description,
    status: p.status,
    priority: p.priority,
    isDraft: p.isDraft,
    createdAt: p.createdAt.toISOString(),
    startDate: p.startDate?.toISOString() ?? null,
    targetDate: p.targetDate?.toISOString() ?? null,
    issueCount: p._count.issues,
    creatorId: p.creatorId,
    memberIds: withoutCreator(p).map((m) => m.userId),
    canManage: editable.has(p.id),
    canDelete: deletable.has(p.id),
    team: p.team,
    lead: p.lead,
  }));
}

// For the Edit project dialog, by project id: of the given projects, those the
// person may edit.
export async function getProjectSetups(user: AuthUser, projectIds: string[]): Promise<Record<string, ProjectSetup>> {
  const projects = await prisma.project.findMany({
    where: { id: { in: projectIds }, AND: projectWhere(user, "project.update") },
    select: {
      id: true,
      milestones: { orderBy: { createdAt: "asc" }, select: { id: true, name: true, description: true, _count: { select: { issues: true } } } },
    },
  });
  const ids = projects.map((p) => p.id);
  await ensureIssueStatuses(ids);
  const milestoneProjects = async (key: "milestone.create" | "milestone.update" | "milestone.delete") => {
    const rows = await prisma.project.findMany({ where: { id: { in: ids }, AND: projectWhere(user, key) }, select: { id: true } });
    return new Set(rows.map((r) => r.id));
  };
  const [statuses, usage, creatable, editable, deletable] = await Promise.all([
    prisma.issueStatus.findMany({ where: { projectId: { in: ids } }, orderBy: ISSUE_STATUS_ORDER }),
    prisma.issue.groupBy({ by: ["projectId", "status"], where: { projectId: { in: ids } }, _count: { _all: true } }),
    milestoneProjects("milestone.create"),
    milestoneProjects("milestone.update"),
    milestoneProjects("milestone.delete"),
  ]);
  const access = statusAccess(user, "issue_status");
  return Object.fromEntries(
    projects.map((p) => [
      p.id,
      {
        workflow: statuses
          .filter((s) => s.projectId === p.id)
          .map((s) => ({
            id: s.id,
            presetId: s.presetId,
            name: s.name,
            isDefault: s.isDefault,
            progress: s.progress,
            issues: usage.find((u) => u.projectId === p.id && u.status === s.name)?._count._all ?? 0,
          })),
        milestones: p.milestones.map(({ _count, ...m }) => ({ ...m, issues: _count.issues })),
        can: {
          changeWorkflow: access.update,
          removeStatus: access.delete,
          createMilestone: creatable.has(p.id),
          editMilestone: editable.has(p.id),
          removeMilestone: deletable.has(p.id),
        },
      },
    ]),
  );
}

export async function getAllVisibleIssues(user: AuthUser): Promise<IssueView[]> {
  const issues = await prisma.issue.findMany({
    where: { project: projectWhere(user, "project.read") },
    orderBy: { createdAt: "desc" },
    include: issueInclude(user?.id),
  });
  return toIssueViews(issues, user);
}

export async function getVisibleTeams(user: AuthUser): Promise<TeamWithProjects[]> {
  const [teams, editable, staffable, projectTeams, issueProjects] = await Promise.all([
    prisma.team.findMany({
      where: teamWhere(user, "team.read"),
      orderBy: { createdAt: "asc" },
      include: {
        projects: {
          where: projectWhere(user, "project.read"),
          orderBy: { createdAt: "desc" },
          select: {
            id: true,
            name: true,
            teamId: true,
            status: true,
            isDraft: true,
            milestones: { orderBy: { createdAt: "asc" }, select: { id: true, name: true } },
          },
        },
        members: { select: { userId: true } },
        lead: { select: { id: true, name: true, avatarUrl: true } },
      },
    }),
    prisma.team.findMany({ where: teamWhere(user, "team.update"), select: { id: true } }),
    // A new lead joins the team, so choosing one needs the right to add members.
    prisma.team.findMany({ where: teamWhere(user, "team.manage_members"), select: { id: true } }),
    prisma.team.findMany({ where: teamWhere(user, "project.create"), select: { id: true } }),
    prisma.project.findMany({ where: projectWhere(user, "issue.create"), select: { id: true } }),
  ]);
  const editableIds = new Set(editable.map((t) => t.id));
  const staffableIds = new Set(staffable.map((t) => t.id));
  const projectTeamIds = new Set(projectTeams.map((t) => t.id));
  const issueProjectIds = new Set(issueProjects.map((p) => p.id));

  return teams.map((team) => ({
      id: team.id,
      name: team.name,
      identifier: team.identifier,
      icon: team.icon,
      color: team.color,
      timezone: team.timezone,
      projects: team.projects.map((p) => ({ ...p, canCreateIssue: issueProjectIds.has(p.id) })),
      memberIds: team.members.map((m) => m.userId),
      lead: team.lead,
      canManage: editableIds.has(team.id),
      canChangeLead: staffableIds.has(team.id),
      canCreateProject: projectTeamIds.has(team.id),
    }));
}

export async function getTeamCycles(teamId: string, user: AuthUser): Promise<CycleOverview[]> {
  const cycles = await prisma.cycle.findMany({
    where: { teamId },
    orderBy: { startDate: "desc" },
    include: {
      issues: {
        where: { project: projectWhere(user, "project.read") },
        select: { status: true, progress: true, projectId: true, subtasks: { select: { status: true, progress: true } } },
      },
    },
  });
  const statusOf = await getIssueStatusLookup(cycles.flatMap((c) => c.issues.map((i) => i.projectId)));
  return cycles.map((c) => ({
    id: c.id,
    teamId: c.teamId,
    number: c.number,
    name: c.name,
    startDate: c.startDate.toISOString(),
    targetDate: c.targetDate.toISOString(),
    status: cycleStatus(c.startDate, c.targetDate),
    issueCount: c.issues.length,
    progressPct: percentDone(progressOf(c.issues.map((i) => issueStanding(i, (status) => statusOf(i.projectId, status), i.subtasks)))),
  }));
}

export async function getCycleIssues(cycleId: string, user: AuthUser): Promise<IssueView[]> {
  const issues = await prisma.issue.findMany({
    where: { cycleId, project: projectWhere(user, "project.read") },
    orderBy: { createdAt: "desc" },
    include: issueInclude(user?.id),
  });
  return toIssueViews(issues, user);
}

export async function getAllUsers(): Promise<UserLite[]> {
  const users = await prisma.user.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      email: true,
      avatarUrl: true,
      role: { select: { id: true, name: true } },
      teamMemberships: { select: { teamId: true } },
    },
  });
  return users.map(({ teamMemberships, ...user }) => ({ ...user, teamIds: teamMemberships.map((m) => m.teamId) }));
}

export async function getWorkspaceRoles() {
  return prisma.workspaceRole.findMany({
    orderBy: { createdAt: "asc" },
    include: { _count: { select: { users: true } } },
  });
}

export interface ProjectStatusReportRow {
  id: string;
  name: string;
  status: string;
  priority: string;
  isDraft: boolean;
  team: { id: string; name: string; identifier: string };
  lead: { id: string; name: string; avatarUrl: string | null };
  startDate: string | null;
  targetDate: string | null;
  total: number;
  counts: Record<string, number>;
  progressPct: number;
}

// Backs both report views: project progress (see issueStanding())
// and the project-by-status breakdown table.
export async function getProjectsStatusReport(user: AuthUser): Promise<ProjectStatusReportRow[]> {
  const projects = await prisma.project.findMany({
    where: projectWhere(user, "project.read"),
    orderBy: { name: "asc" },
    include: {
      team: { select: { id: true, name: true, identifier: true } },
      lead: { select: { id: true, name: true, avatarUrl: true } },
      issues: { select: { id: true, parentId: true, status: true, progress: true } },
    },
  });

  const statusesByProject = await getIssueStatusesByProject(projects.map((p) => p.id));

  return projects.map((p) => {
    const workflow = statusesByProject[p.id] ?? [];
    const counts: Record<string, number> = {};
    for (const s of workflow) counts[s.name] = 0;
    for (const i of p.issues) counts[i.status] = (counts[i.status] ?? 0) + 1;
    return {
      id: p.id,
      name: p.name,
      status: p.status,
      priority: p.priority,
      isDraft: p.isDraft,
      team: p.team,
      lead: p.lead,
      startDate: p.startDate?.toISOString() ?? null,
      targetDate: p.targetDate?.toISOString() ?? null,
      total: p.issues.length,
      counts,
      progressPct: percentDone(progressOf(issueStandings(p.issues, statusLookup(workflow)))),
    };
  });
}

export interface MemberReportRow {
  id: string;
  name: string;
  email: string;
  bankId: string | null;
  avatarUrl: string | null;
  role: { id: string; name: string } | null;
  teams: string[];
  projectCount: number;
  assignedIssueCount: number;
  createdIssueCount: number;
}

export async function getMembersReport(): Promise<MemberReportRow[]> {
  const users = await prisma.user.findMany({
    orderBy: { name: "asc" },
    select: {
      id: true,
      name: true,
      email: true,
      bankId: true,
      avatarUrl: true,
      role: { select: { id: true, name: true } },
      teamMemberships: { select: { team: { select: { identifier: true } } } },
      projectsLed: { select: { id: true } },
      projectMemberships: { select: { projectId: true, project: { select: { creatorId: true } } } },
      _count: { select: { assignedIssues: true, createdIssues: true } },
    },
  });

  return users.map((u) => ({
    id: u.id,
    name: u.name,
    email: u.email,
    bankId: u.bankId,
    avatarUrl: u.avatarUrl,
    role: u.role,
    teams: u.teamMemberships.map((tm) => tm.team.identifier),
    // Led or joined. Having created a project doesn't count by itself.
    projectCount: new Set([
      ...u.projectsLed.map((p) => p.id),
      ...u.projectMemberships.filter((m) => m.project.creatorId !== u.id).map((m) => m.projectId),
    ]).size,
    assignedIssueCount: u._count.assignedIssues,
    createdIssueCount: u._count.createdIssues,
  }));
}

// Project statuses are workspace-wide and database driven. The table is seeded
// with the original five-step lifecycle the first time it's read while empty.
export async function getProjectStatuses(): Promise<ProjectStatusDef[]> {
  let rows = await prisma.projectStatus.findMany({ orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
  if (rows.length === 0) {
    await prisma.projectStatus.createMany({ data: DEFAULT_PROJECT_STATUSES });
    rows = await prisma.projectStatus.findMany({ orderBy: [{ position: "asc" }, { createdAt: "asc" }] });
  }
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    color: r.color,
    category: isProjectStatusCategory(r.category) ? r.category : "planned",
    position: r.position,
    isDefault: r.isDefault,
  }));
}

export async function getProjectStatusUsage(): Promise<Record<string, number>> {
  const groups = await prisma.project.groupBy({ by: ["status"], _count: { _all: true } });
  return Object.fromEntries(groups.map((g) => [g.status, g._count._all]));
}

function toStatusDef(r: { id: string; name: string; color: string; category: string; position: number; isDefault: boolean; progress: number | null }) {
  return {
    id: r.id,
    name: r.name,
    color: r.color,
    category: isProjectStatusCategory(r.category) ? r.category : ("planned" as const),
    position: r.position,
    isDefault: r.isDefault,
    progress: r.progress,
  };
}

// The workspace preset library, seeded on first read.
export async function getIssueStatusPresets(): Promise<IssueStatusPresetDef[]> {
  const order = [{ position: "asc" as const }, { createdAt: "asc" as const }];
  let rows = await prisma.issueStatusPreset.findMany({ orderBy: order });
  if (rows.length === 0) {
    try {
      await prisma.issueStatusPreset.createMany({ data: DEFAULT_ISSUE_STATUS_PRESETS });
    } catch (err) {
      if ((err as { code?: string }).code !== "P2002") throw err;
    }
    rows = await prisma.issueStatusPreset.findMany({ orderBy: order });
  }
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    color: r.color,
    category: isProjectStatusCategory(r.category) ? r.category : "planned",
    position: r.position,
    preselected: r.preselected,
    progress: r.progress,
  }));
}

// Number of projects using each preset, keyed by preset id.
export async function getIssueStatusPresetUsage(): Promise<Record<string, number>> {
  const groups = await prisma.issueStatus.groupBy({ by: ["presetId"], where: { presetId: { not: null } }, _count: { _all: true } });
  return Object.fromEntries(groups.map((g) => [g.presetId!, g._count._all]));
}

// Issue workflow statuses are per project. A project without any rows gets the
// preselected presets (the first backlog-type one as default).
async function ensureIssueStatuses(projectIds: string[]) {
  if (projectIds.length === 0) return;
  const seeded = await prisma.issueStatus.groupBy({ by: ["projectId"], where: { projectId: { in: projectIds } } });
  const have = new Set(seeded.map((g) => g.projectId));
  const missing = projectIds.filter((id) => !have.has(id));
  if (missing.length === 0) return;
  const presets = (await getIssueStatusPresets()).filter((p) => p.preselected);
  for (const projectId of missing) {
    try {
      await prisma.issueStatus.createMany({ data: workflowRowsFromPresets(projectId, presets) });
    } catch (err) {
      // A concurrent request seeded the same project first; its rows are fine.
      if ((err as { code?: string }).code !== "P2002") throw err;
    }
  }
}

// IssueStatus rows for a project from chosen presets, in the given order.
export function workflowRowsFromPresets(projectId: string, presets: IssueStatusPresetDef[], defaultPresetId?: string | null) {
  const defaultId =
    presets.find((p) => p.id === defaultPresetId)?.id ??
    presets.find((p) => p.category === "backlog")?.id ??
    presets[0]?.id;
  return presets.map((p, position) => ({
    projectId,
    presetId: p.id,
    name: p.name,
    color: p.color,
    category: p.category,
    position,
    isDefault: p.id === defaultId,
    progress: p.progress,
  }));
}

const ISSUE_STATUS_ORDER = [{ position: "asc" as const }, { createdAt: "asc" as const }];

export async function getIssueStatuses(projectId: string): Promise<IssueStatusDef[]> {
  await ensureIssueStatuses([projectId]);
  const rows = await prisma.issueStatus.findMany({ where: { projectId }, orderBy: ISSUE_STATUS_ORDER });
  return rows.map(toStatusDef);
}

// Workflows for many projects at once, keyed by project id.
export async function getIssueStatusesByProject(projectIds: string[]): Promise<Record<string, IssueStatusDef[]>> {
  await ensureIssueStatuses(projectIds);
  const rows = await prisma.issueStatus.findMany({ where: { projectId: { in: projectIds } }, orderBy: ISSUE_STATUS_ORDER });
  const byProject: Record<string, IssueStatusDef[]> = Object.fromEntries(projectIds.map((id) => [id, []]));
  for (const r of rows) byProject[r.projectId].push(toStatusDef(r));
  return byProject;
}

export async function getIssueStatusUsage(projectId: string): Promise<Record<string, number>> {
  const groups = await prisma.issue.groupBy({ by: ["status"], where: { projectId }, _count: { _all: true } });
  return Object.fromEntries(groups.map((g) => [g.status, g._count._all]));
}

// What an issue's status means in its own project's workflow: its category, and
// how far along issues in it are, from 0 to 1. Undefined when the workflow doesn't
// have that status. issueStanding() says how far a particular issue is.
export async function getIssueStatusLookup(
  projectIds: string[],
): Promise<(projectId: string, status: string) => IssueStanding | undefined> {
  const byProject = await getIssueStatusesByProject(Array.from(new Set(projectIds)));
  const lookups = new Map(Object.entries(byProject).map(([projectId, workflow]) => [projectId, statusLookup(workflow)]));
  return (projectId, status) => lookups.get(projectId)?.(status);
}

// Whether an issue's status counts as closed (completed or canceled category)
// in its own project's workflow.
export async function getClosedIssueStatusLookup(projectIds: string[]): Promise<(projectId: string, status: string) => boolean> {
  const statusOf = await getIssueStatusLookup(projectIds);
  return (projectId, status) => isClosedCategory(statusOf(projectId, status)?.category ?? "");
}

// Names for the ids stored in issue activity values: assignee user ids,
// milestone ids and cycle ids. Deleted records simply have no entry.
export async function getActivityReferenceNames(
  activity: { field: string; fromValue: string | null; toValue: string | null }[],
): Promise<Record<string, string>> {
  const userIds = new Set<string>();
  const milestoneIds = new Set<string>();
  const cycleIds = new Set<string>();
  for (const a of activity) {
    for (const v of [a.fromValue, a.toValue]) {
      if (!v) continue;
      if (a.field === "assignees") v.split(",").filter(Boolean).forEach((id) => userIds.add(id));
      if (a.field === "milestoneId") milestoneIds.add(v);
      if (a.field === "cycleId") cycleIds.add(v);
    }
  }
  const [users, milestones, cycles] = await Promise.all([
    userIds.size ? prisma.user.findMany({ where: { id: { in: [...userIds] } }, select: { id: true, name: true } }) : [],
    milestoneIds.size
      ? prisma.milestone.findMany({ where: { id: { in: [...milestoneIds] } }, select: { id: true, name: true } })
      : [],
    cycleIds.size
      ? prisma.cycle.findMany({ where: { id: { in: [...cycleIds] } }, select: { id: true, name: true, number: true } })
      : [],
  ]);
  const names: Record<string, string> = {};
  for (const u of users) names[u.id] = u.name;
  for (const m of milestones) names[m.id] = m.name;
  for (const c of cycles) names[c.id] = c.name?.trim() || `Cycle ${c.number}`;
  return names;
}
