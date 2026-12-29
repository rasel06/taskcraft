export const PROJECT_STATUS_CATEGORIES = [
  { key: "backlog", label: "Backlog", description: "Not planned yet" },
  { key: "planned", label: "Not started", description: "Planned / to do, not started yet" },
  { key: "started", label: "In progress", description: "Actively being worked on" },
  { key: "completed", label: "Completed", description: "Finished successfully" },
  { key: "canceled", label: "Canceled", description: "Stopped without finishing" },
] as const;

export type ProjectStatusCategory = (typeof PROJECT_STATUS_CATEGORIES)[number]["key"];

export type StatusKind = "project" | "issue";

export interface ProjectStatusDef {
  id: string;
  name: string;
  color: string;
  category: ProjectStatusCategory;
  position: number;
  isDefault: boolean;
}

export const PROJECT_STATUS_COLORS = [
  "#71717a",
  "#a1a1aa",
  "#6366f1",
  "#0ea5e9",
  "#14b8a6",
  "#10b981",
  "#84cc16",
  "#f59e0b",
  "#f97316",
  "#ef4444",
  "#ec4899",
  "#a855f7",
];

// Seeded into the ProjectStatus table the first time it's read while empty,
// matching the lifecycle the app shipped with.
export const DEFAULT_PROJECT_STATUSES: Omit<ProjectStatusDef, "id">[] = [
  { name: "Backlog", color: "#71717a", category: "backlog", position: 0, isDefault: false },
  { name: "Planned", color: "#a1a1aa", category: "planned", position: 1, isDefault: true },
  { name: "Active", color: "#6366f1", category: "started", position: 2, isDefault: false },
  { name: "Completed", color: "#10b981", category: "completed", position: 3, isDefault: false },
  { name: "Cancelled", color: "#ef4444", category: "canceled", position: 4, isDefault: false },
];

// Issue statuses (a project's workflow rows) share the same shape.
export interface IssueStatusDef extends ProjectStatusDef {
  // Set by hand for a status in progress, 0 to 99. Null for automatic.
  progress: number | null;
}

export interface IssueStatusPresetDef {
  id: string;
  name: string;
  color: string;
  category: ProjectStatusCategory;
  position: number;
  preselected: boolean;
  // What a project starts with when it adds this status. Null for automatic.
  progress: number | null;
}

// Seeded into the IssueStatusPreset library the first time it's read while
// empty. The five original columns are preselected for new projects; the rest
// are available to add.
export const DEFAULT_ISSUE_STATUS_PRESETS: Omit<IssueStatusPresetDef, "id" | "progress">[] = [
  { name: "Backlog", color: "#71717a", category: "backlog", position: 0, preselected: true },
  { name: "Todo", color: "#3b82f6", category: "planned", position: 1, preselected: true },
  { name: "In Progress", color: "#f59e0b", category: "started", position: 2, preselected: true },
  { name: "In Review", color: "#a855f7", category: "started", position: 3, preselected: false },
  { name: "Testing", color: "#14b8a6", category: "started", position: 4, preselected: false },
  { name: "Blocked", color: "#f97316", category: "started", position: 5, preselected: false },
  { name: "Done", color: "#10b981", category: "completed", position: 6, preselected: true },
  { name: "Cancelled", color: "#ef4444", category: "canceled", position: 7, preselected: true },
];

export function isClosedCategory(category: string): boolean {
  return category === "completed" || category === "canceled";
}

// Percentages set by hand stop at 99: only a closed issue is at 100%.
export const MAX_PROGRESS = 99;

export function isProgress(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= MAX_PROGRESS;
}

// As kept in an issue's history.
export const formatProgress = (value: string | null) => (value === null ? "Automatic" : `${value}%`);

// How far along an issue in each status is, from 0 to 1. Statuses that aren't
// started count for nothing and closed ones in full. Those in progress have the
// percentage set for them, or an automatic one: they split the way evenly in the
// order of the workflow, so a single one is halfway and three are at 1/4, 2/4 and
// 3/4. The automatic ones make room for one that was set higher than its place
// would give it, and ignore one that was set lower, such as a Blocked column.
export function issueShares(workflow: Pick<IssueStatusDef, "name" | "category" | "position" | "progress">[]): Map<string, number> {
  const all = workflow.filter((s) => s.category === "started").sort((a, b) => a.position - b.position);
  const steps = all.filter((s, i) => s.progress === null || s.progress / 100 >= (i + 1) / (all.length + 1));
  const automatic = (status: (typeof all)[number]) => {
    const at = steps.indexOf(status);
    let from = at;
    while (steps[from]?.progress === null) from--;
    let to = at;
    while (steps[to]?.progress === null) to++;
    const low = (steps[from]?.progress ?? 0) / 100;
    const high = (steps[to]?.progress ?? 100) / 100;
    return low + ((high - low) * (at - from)) / (to - from);
  };
  return new Map(
    workflow.map((s) => [
      s.name,
      isClosedCategory(s.category) ? 1 : s.category !== "started" ? 0 : s.progress === null ? automatic(s) : s.progress / 100,
    ]),
  );
}

// Where an issue stands: the category of its status, and how far along it is
// from 0 to 1.
export interface IssueStanding {
  category: ProjectStatusCategory;
  share: number;
}

type StatusLookup = (status: string) => IssueStanding | undefined;

export function statusLookup(workflow: IssueStatusDef[]): StatusLookup {
  const shares = issueShares(workflow);
  const standings = new Map(workflow.map((s) => [s.name, { category: s.category, share: shares.get(s.name)! }]));
  return (status) => standings.get(status);
}

interface Work {
  status: string;
  // Set by hand, 0 to 99.
  progress: number | null;
}

// The status decides whether an issue is started and closed. One in progress is
// as far along as was set on the issue itself, or else as its subtasks are on
// average, or else as its status says. A status that isn't in the workflow
// counts as not started.
export function issueStanding(issue: Work, statusOf: StatusLookup, subtasks: Work[] = []): IssueStanding {
  const status = statusOf(issue.status) ?? { category: "planned", share: 0 };
  if (status.category !== "started") return status;
  if (issue.progress !== null) return { ...status, share: issue.progress / 100 };
  const parts = subtasks.map((s) => issueStanding(s, statusOf)).filter((s) => s.category !== "canceled");
  if (parts.length === 0) return status;
  // It isn't closed yet, even when all its subtasks are.
  return { ...status, share: Math.min(MAX_PROGRESS / 100, parts.reduce((sum, s) => sum + s.share, 0) / parts.length) };
}

// For all issues of a project together: subtasks are always in their parent's
// project, so they are among them.
export function issueStandings(issues: (Work & { id: string; parentId: string | null })[], statusOf: StatusLookup): IssueStanding[] {
  const subtasks = new Map<string, Work[]>();
  for (const i of issues) if (i.parentId) subtasks.set(i.parentId, [...(subtasks.get(i.parentId) ?? []), i]);
  return issues.map((i) => issueStanding(i, statusOf, subtasks.get(i.id)));
}

export interface Progress {
  // Without the cancelled ones, which don't count.
  total: number;
  // Completed.
  done: number;
  // In a status that counts as in progress.
  started: number;
  // What the started ones add, in whole issues: two that are halfway count as 1.
  partial: number;
  cancelled: number;
}

export function progressOf(issues: IssueStanding[]): Progress {
  const started = issues.filter((i) => i.category === "started");
  const cancelled = issues.filter((i) => i.category === "canceled").length;
  return {
    total: issues.length - cancelled,
    done: issues.filter((i) => i.category === "completed").length,
    started: started.length,
    partial: started.reduce((sum, i) => sum + i.share, 0),
    cancelled,
  };
}

export const percentDone = (p: Progress) => percentOf(p.done + p.partial, p.total);

// Shows 0% only when nothing has started and 100% only when everything is closed.
export function percentOf(part: number, total: number): number {
  if (total === 0 || part <= 0) return 0;
  // The bit extra makes 57.5 round up when adding shares left it at 57.49999.
  return part >= total ? 100 : Math.min(99, Math.max(1, Math.round((part / total) * 100 + 1e-9)));
}

const CATEGORY_KEYS = new Set<string>(PROJECT_STATUS_CATEGORIES.map((c) => c.key));

export function isProjectStatusCategory(value: string): value is ProjectStatusCategory {
  return CATEGORY_KEYS.has(value);
}

export function isHexColor(value: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(value);
}
