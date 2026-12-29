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
export type IssueStatusDef = ProjectStatusDef;

export interface IssueStatusPresetDef {
  id: string;
  name: string;
  color: string;
  category: ProjectStatusCategory;
  position: number;
  preselected: boolean;
}

// Seeded into the IssueStatusPreset library the first time it's read while
// empty. The five original columns are preselected for new projects; the rest
// are available to add.
export const DEFAULT_ISSUE_STATUS_PRESETS: Omit<IssueStatusPresetDef, "id">[] = [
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

// How far along an issue in each status is, from 0 to 1. Statuses that aren't
// started count for nothing and closed ones in full. The ones in progress split
// the way between them in the order of the workflow: a single one is halfway,
// three are at 1/4, 2/4 and 3/4.
export function issueShares(workflow: Pick<IssueStatusDef, "name" | "category" | "position">[]): Map<string, number> {
  const started = workflow.filter((s) => s.category === "started").sort((a, b) => a.position - b.position);
  return new Map(
    workflow.map((s) => [
      s.name,
      isClosedCategory(s.category) ? 1 : s.category === "started" ? (started.indexOf(s) + 1) / (started.length + 1) : 0,
    ]),
  );
}

export interface Progress {
  total: number;
  done: number;
  // In a status that counts as in progress.
  started: number;
  // What the started ones add, in whole issues: two that are halfway count as 1.
  partial: number;
}

// The progress of issues of one project, given the status of each.
export function progressOf(statuses: string[], workflow: IssueStatusDef[]): Progress {
  const shares = issueShares(workflow);
  const categoryOf = (status: string) => workflow.find((s) => s.name === status)?.category ?? "";
  const started = statuses.filter((s) => categoryOf(s) === "started");
  return {
    total: statuses.length,
    done: statuses.filter((s) => isClosedCategory(categoryOf(s))).length,
    started: started.length,
    partial: started.reduce((sum, s) => sum + (shares.get(s) ?? 0), 0),
  };
}

// Shows 0% only when nothing has started and 100% only when everything is closed.
export function percentOf(part: number, total: number): number {
  if (total === 0 || part <= 0) return 0;
  return part >= total ? 100 : Math.min(99, Math.max(1, Math.round((part / total) * 100)));
}

const CATEGORY_KEYS = new Set<string>(PROJECT_STATUS_CATEGORIES.map((c) => c.key));

export function isProjectStatusCategory(value: string): value is ProjectStatusCategory {
  return CATEGORY_KEYS.has(value);
}

export function isHexColor(value: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(value);
}
