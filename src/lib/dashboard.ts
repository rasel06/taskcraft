import { getAssignedIssues, getClosedIssueStatusLookup, getProjectStatuses } from "@/lib/data";
import { dueState, toDay } from "@/lib/due-dates";
import type { IssueView } from "@/lib/issue-view";
import { projectWhere, type PolicyUser } from "@/lib/policy";
import { prisma } from "@/lib/prisma";
import { isClosedCategory } from "@/lib/project-status";

// What the Dashboard shows. Everything is worked out from issues when the page
// opens; nothing is stored.

export const MAX_ATTENTION = 10;
export const MAX_PROJECTS = 10;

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
  overdue: number;
  blocked: number;
}

export interface Dashboard {
  counts: { open: number; overdue: number; soon: number; blocked: number; quiet: number };
  // Open issues of this person that need a look, most urgent first.
  attention: IssueView[];
  // How many there are in all; `attention` has the first ones.
  attentionTotal: number;
  projects: DashboardProject[];
  projectTotal: number;
}

const DUE_RANK = { overdue: 0, soon: 1, later: 2, none: 2 };

export async function getDashboard(user: NonNullable<PolicyUser>): Promise<Dashboard> {
  const [assigned, projects] = await Promise.all([getAssignedIssues(user), getRunningProjects(user)]);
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
    projects: projects.slice(0, MAX_PROJECTS),
    projectTotal: projects.length,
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
  const isClosed = await getClosedIssueStatusLookup(
    rows.flatMap((p) => [p.id, ...p.issues.flatMap((i) => i.blockedBy.map((b) => b.blocker.projectId))]),
  );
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
        overdue: open.filter((i) => dueState({ dueDate: toDay(i.dueDate), closed: false }) === "overdue").length,
        blocked: open.filter((i) => i.blockedBy.some(({ blocker }) => !isClosed(blocker.projectId, blocker.status))).length,
      };
    })
    .sort((a, b) => b.overdue - a.overdue || (a.targetDate ?? "9").localeCompare(b.targetDate ?? "9") || a.name.localeCompare(b.name));
}
