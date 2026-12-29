import { PRIORITIES, type Priority } from "@/lib/constants";
import { getAssignedIssues, getClosedIssueStatusLookup, getIssueStatusLookup, getProjectStatuses } from "@/lib/data";
import { addDays, dueState, formatDay, fromDay, isDay, toDay, today } from "@/lib/due-dates";
import type { IssueView } from "@/lib/issue-view";
import { projectWhere, type PolicyUser } from "@/lib/policy";
import { prisma } from "@/lib/prisma";
import { isClosedCategory } from "@/lib/project-status";

// What the Dashboard shows. Everything is worked out from issues when the page
// opens; nothing is stored.

export const MAX_ATTENTION = 10;
export const MAX_PROJECTS = 10;
export const WEEKS = 8;

export interface DashboardProject {
  id: string;
  name: string;
  teamIdentifier: string;
  status: string;
  targetDate: string | null;
  // The target date has passed.
  late: boolean;
  total: number;
  done: number;
  // Open, in a status that counts as in progress.
  started: number;
  // What the started issues add to the progress, in whole issues: two that are
  // halfway count as 1. See issueShares().
  partial: number;
  overdue: number;
  blocked: number;
}

// A week from Sunday to Saturday, in Dhaka days.
export interface DashboardWeek {
  start: string;
  end: string;
  created: number;
  closed: number;
}

export interface Dashboard {
  counts: { open: number; overdue: number; soon: number; blocked: number; quiet: number };
  // Open issues of this person that need a look, most urgent first.
  attention: IssueView[];
  // How many there are in all; `attention` has the first ones.
  attentionTotal: number;
  // This person's open issues, most urgent priority first.
  priorities: { priority: Priority; count: number }[];
  projects: DashboardProject[];
  projectTotal: number;
  // Issues of all running projects together, not only the listed ones.
  progress: { total: number; done: number; started: number; partial: number };
  // Oldest first; the last one is the current week.
  weeks: DashboardWeek[];
}

const DUE_RANK = { overdue: 0, soon: 1, later: 2, none: 2 };

export async function getDashboard(user: NonNullable<PolicyUser>): Promise<Dashboard> {
  const [assigned, projects, weeks] = await Promise.all([getAssignedIssues(user), getRunningProjects(user), getWeeks(user)]);
  const sum = (key: "total" | "done" | "started" | "partial") => projects.reduce((n, p) => n + p[key], 0);
  const open = assigned.filter((i) => !i.closed);
  const attention = open
    .filter(needsAttention)
    .sort(
      (a, b) =>
        DUE_RANK[dueState(a)] - DUE_RANK[dueState(b)] ||
        (a.dueDate ?? "9").localeCompare(b.dueDate ?? "9") ||
        Number(b.blockedBy.length > 0) - Number(a.blockedBy.length > 0) ||
        a.id.localeCompare(b.id, "en", { numeric: true }),
    );
  return {
    counts: {
      open: open.length,
      overdue: open.filter((i) => dueState(i) === "overdue").length,
      soon: open.filter((i) => dueState(i) === "soon").length,
      blocked: open.filter((i) => i.blockedBy.length > 0).length,
      quiet: open.filter((i) => i.quiet).length,
    },
    attention: attention.slice(0, MAX_ATTENTION),
    attentionTotal: attention.length,
    priorities: [...PRIORITIES].reverse().map((priority) => ({ priority, count: open.filter((i) => i.priority === priority).length })),
    projects: projects.slice(0, MAX_PROJECTS),
    projectTotal: projects.length,
    progress: { total: sum("total"), done: sum("done"), started: sum("started"), partial: sum("partial") },
    weeks,
  };
}

// Overdue, due soon, blocked or over its time limit.
export const needsAttention = (issue: IssueView) =>
  !issue.closed && (["overdue", "soon"].includes(dueState(issue)) || issue.blockedBy.length > 0 || !!issue.quiet);

type Part = "done" | "started" | "waiting";

// Published projects the person can see that aren't completed or cancelled,
// with what the Dashboard needs to know about each issue.
async function getRunning(user: PolicyUser, projectId?: string) {
  const statuses = await getProjectStatuses();
  const finished = statuses.filter((s) => isClosedCategory(s.category)).map((s) => s.name);
  const rows = await prisma.project.findMany({
    where: { id: projectId, isDraft: false, status: { notIn: finished }, AND: projectWhere(user, "project.read") },
    select: {
      id: true,
      name: true,
      status: true,
      targetDate: true,
      team: { select: { identifier: true } },
      issues: {
        select: { id: true, status: true, dueDate: true, blockedBy: { select: { blocker: { select: { projectId: true, status: true } } } } },
      },
    },
  });
  const statusOf = await getIssueStatusLookup(
    rows.flatMap((p) => [p.id, ...p.issues.flatMap((i) => i.blockedBy.map((b) => b.blocker.projectId))]),
  );
  const partOf = (projectId: string, status: string): Part => {
    const category = statusOf(projectId, status)?.category ?? "";
    return isClosedCategory(category) ? "done" : category === "started" ? "started" : "waiting";
  };
  return rows.map((p) => ({
    ...p,
    issues: p.issues.map((i) => {
      const part = partOf(p.id, i.status);
      return {
        id: i.id,
        part,
        share: statusOf(p.id, i.status)?.share ?? 0,
        overdue: dueState({ dueDate: toDay(i.dueDate), closed: part === "done" }) === "overdue",
        blocked: part !== "done" && i.blockedBy.some(({ blocker }) => partOf(blocker.projectId, blocker.status) !== "done"),
      };
    }),
  }));
}

// Those with the most overdue issues first.
async function getRunningProjects(user: PolicyUser): Promise<DashboardProject[]> {
  const rows = await getRunning(user);
  return rows
    .map((p): DashboardProject => {
      const targetDate = toDay(p.targetDate);
      return {
        id: p.id,
        name: p.name,
        teamIdentifier: p.team.identifier,
        status: p.status,
        targetDate,
        late: dueState({ dueDate: targetDate, closed: false }) === "overdue",
        total: p.issues.length,
        done: p.issues.filter((i) => i.part === "done").length,
        started: p.issues.filter((i) => i.part === "started").length,
        partial: p.issues.reduce((sum, i) => sum + (i.part === "started" ? i.share : 0), 0),
        overdue: p.issues.filter((i) => i.overdue).length,
        blocked: p.issues.filter((i) => i.blocked).length,
      };
    })
    .sort((a, b) => b.overdue - a.overdue || (a.targetDate ?? "9").localeCompare(b.targetDate ?? "9") || a.name.localeCompare(b.name));
}

// The days (in Dhaka) on which issues were created and closed, in every
// published project the person can see, for issues where either was on or after
// `from`. An issue counts as closed on the day it got its present status, so
// one that was reopened doesn't count.
async function getIssueDays(user: PolicyUser, from: string): Promise<{ id: string; created: string; closed: string | null }[]> {
  // A day early, because the days are in Dhaka and the database is in UTC.
  const since = fromDay(addDays(from, -1));
  const issues = await prisma.issue.findMany({
    where: {
      project: { isDraft: false, AND: projectWhere(user, "project.read") },
      OR: [{ createdAt: { gte: since } }, { activity: { some: { field: "status", createdAt: { gte: since } } } }],
    },
    select: {
      id: true,
      projectId: true,
      status: true,
      createdAt: true,
      activity: { where: { field: "status" }, orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
    },
  });
  const isClosed = await getClosedIssueStatusLookup(issues.map((i) => i.projectId));
  return issues.map((i) => ({
    id: i.id,
    created: today(i.createdAt),
    closed: isClosed(i.projectId, i.status) ? today(i.activity[0]?.createdAt ?? i.createdAt) : null,
  }));
}

const inWeek = (day: string | null, start: string) => day !== null && start <= day && day <= addDays(start, 6);

async function getWeeks(user: PolicyUser): Promise<DashboardWeek[]> {
  const now = today();
  const sunday = addDays(now, -fromDay(now).getUTCDay());
  const starts = Array.from({ length: WEEKS }, (_, i) => addDays(sunday, (i - WEEKS + 1) * 7));
  const issues = await getIssueDays(user, starts[0]);
  return starts.map((start) => ({
    start,
    end: addDays(start, 6),
    created: issues.filter((i) => inWeek(i.created, start)).length,
    closed: issues.filter((i) => inWeek(i.closed, start)).length,
  }));
}

// What the Dashboard's numbers about projects link to: /views with one of these.
const SHOW = { done: "Closed", started: "In progress", waiting: "Not started", overdue: "Overdue", blocked: "Blocked" } as const;

export interface IssueScope {
  label: string;
  ids: Set<string>;
}

// The issues behind such a number, counted the same way. Null when the address
// doesn't ask for any.
export async function getIssueScope(user: PolicyUser, params: Record<string, unknown>): Promise<IssueScope | null> {
  const { show, project, created, closed } = params;
  if (typeof show === "string" && Object.hasOwn(SHOW, show)) {
    const key = show as keyof typeof SHOW;
    const projectId = typeof project === "string" ? project : undefined;
    const rows = await getRunning(user, projectId);
    const matches = rows.flatMap((p) => p.issues).filter((i) => (key === "overdue" || key === "blocked" ? i[key] : i.part === key));
    return {
      label: `${SHOW[key]} in ${projectId ? (rows[0]?.name ?? "a project you can't see or that is finished") : "all projects in progress"}`,
      ids: new Set(matches.map((i) => i.id)),
    };
  }
  const start = [created, closed].find(isDay);
  if (!start) return null;
  const key = start === created ? "created" : "closed";
  const issues = await getIssueDays(user, start);
  return {
    label: `${key === "created" ? "New" : "Closed"} from ${formatDay(start, false)} to ${formatDay(addDays(start, 6))}`,
    ids: new Set(issues.filter((i) => inWeek(i[key], start)).map((i) => i.id)),
  };
}
