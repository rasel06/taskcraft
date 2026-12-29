import { PRIORITIES, type Priority } from "@/lib/constants";
import { getAssignedIssues, getIssueCategoryLookup, getProjectStatuses } from "@/lib/data";
import { addDays, dueState, fromDay, toDay, today } from "@/lib/due-dates";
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
  progress: { total: number; done: number; started: number };
  // Oldest first; the last one is the current week.
  weeks: DashboardWeek[];
}

const DUE_RANK = { overdue: 0, soon: 1, later: 2, none: 2 };

export async function getDashboard(user: NonNullable<PolicyUser>): Promise<Dashboard> {
  const [assigned, projects, weeks] = await Promise.all([getAssignedIssues(user), getRunningProjects(user), getWeeks(user)]);
  const sum = (key: "total" | "done" | "started") => projects.reduce((n, p) => n + p[key], 0);
  const open = assigned.filter((i) => !i.closed);
  const attention = open
    .filter((i) => ["overdue", "soon"].includes(dueState(i)) || i.blockedBy.length > 0 || i.quiet)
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
    progress: { total: sum("total"), done: sum("done"), started: sum("started") },
    weeks,
  };
}

// Published projects the person can see that aren't completed or cancelled,
// those with the most overdue issues first.
async function getRunningProjects(user: PolicyUser): Promise<DashboardProject[]> {
  const statuses = await getProjectStatuses();
  const finished = statuses.filter((s) => isClosedCategory(s.category)).map((s) => s.name);
  const rows = await prisma.project.findMany({
    where: { isDraft: false, status: { notIn: finished }, AND: projectWhere(user, "project.read") },
    select: {
      id: true,
      name: true,
      status: true,
      targetDate: true,
      team: { select: { identifier: true } },
      issues: {
        select: { status: true, dueDate: true, blockedBy: { select: { blocker: { select: { projectId: true, status: true } } } } },
      },
    },
  });
  const categoryOf = await getIssueCategoryLookup(
    rows.flatMap((p) => [p.id, ...p.issues.flatMap((i) => i.blockedBy.map((b) => b.blocker.projectId))]),
  );
  const isClosed = (projectId: string, status: string) => isClosedCategory(categoryOf(projectId, status) ?? "");
  return rows
    .map((p): DashboardProject => {
      const open = p.issues.filter((i) => !isClosed(p.id, i.status));
      const targetDate = toDay(p.targetDate);
      return {
        id: p.id,
        name: p.name,
        teamIdentifier: p.team.identifier,
        status: p.status,
        targetDate,
        late: dueState({ dueDate: targetDate, closed: false }) === "overdue",
        total: p.issues.length,
        done: p.issues.length - open.length,
        started: open.filter((i) => categoryOf(p.id, i.status) === "started").length,
        overdue: open.filter((i) => dueState({ dueDate: toDay(i.dueDate), closed: false }) === "overdue").length,
        blocked: open.filter((i) => i.blockedBy.some(({ blocker }) => !isClosed(blocker.projectId, blocker.status))).length,
      };
    })
    .sort((a, b) => b.overdue - a.overdue || (a.targetDate ?? "9").localeCompare(b.targetDate ?? "9") || a.name.localeCompare(b.name));
}

// How many issues were created and closed in each of the last weeks, in every
// published project the person can see. An issue counts as closed in the week
// it got its present status, so one that was reopened doesn't count.
async function getWeeks(user: PolicyUser): Promise<DashboardWeek[]> {
  const now = today();
  const sunday = addDays(now, -fromDay(now).getUTCDay());
  const weeks = Array.from({ length: WEEKS }, (_, i): DashboardWeek => {
    const start = addDays(sunday, (i - WEEKS + 1) * 7);
    return { start, end: addDays(start, 6), created: 0, closed: 0 };
  });
  // A day early, because the days are in Dhaka and the database is in UTC.
  const since = fromDay(addDays(weeks[0].start, -1));
  const issues = await prisma.issue.findMany({
    where: {
      project: { isDraft: false, AND: projectWhere(user, "project.read") },
      OR: [{ createdAt: { gte: since } }, { activity: { some: { field: "status", createdAt: { gte: since } } } }],
    },
    select: {
      projectId: true,
      status: true,
      createdAt: true,
      activity: { where: { field: "status" }, orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
    },
  });
  const categoryOf = await getIssueCategoryLookup(issues.map((i) => i.projectId));
  const weekOf = (moment: Date) => {
    const day = today(moment);
    return weeks.find((w) => w.start <= day && day <= w.end);
  };
  for (const issue of issues) {
    const created = weekOf(issue.createdAt);
    if (created) created.created += 1;
    if (!isClosedCategory(categoryOf(issue.projectId, issue.status) ?? "")) continue;
    const closed = weekOf(issue.activity[0]?.createdAt ?? issue.createdAt);
    if (closed) closed.closed += 1;
  }
  return weeks;
}
