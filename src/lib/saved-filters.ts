import { PRIORITIES } from "@/lib/constants";
import { parseLabels } from "@/lib/labels";

// How a board is set up, and what a saved filter keeps of it. Shared by the
// board and the Server Actions.
export const GROUPS = { status: "Status", priority: "Priority", assignee: "Assignee", milestone: "Milestone" } as const;
export const ORDERS = { created: "Created", due: "Due date", priority: "Priority", title: "Title" } as const;
export const DUE_FILTERS = { overdue: "Overdue", soon: "Due soon", none: "No due date" } as const;

// How issues without a milestone are listed and filtered.
export const NO_MILESTONE = "No milestone";

export type GroupBy = keyof typeof GROUPS;
export type OrderBy = keyof typeof ORDERS;
export type DueFilter = keyof typeof DUE_FILTERS;
export type Layout = "board" | "list";

export interface BoardSetup {
  search: string;
  groupBy: GroupBy;
  orderBy: OrderBy;
  layout: Layout;
  priorities: string[];
  due: DueFilter[];
  // Only issues over their time limit.
  quiet: boolean;
  // Only issues that wait for an open one.
  blocked: boolean;
  labels: string[];
  // By name, so that it works on boards with several projects.
  milestones: string[];
}

export interface SavedFilterDef {
  id: string;
  name: string;
  setup: BoardSetup;
}

export const MAX_SAVED_FILTERS = 30;
export const MAX_FILTER_NAME = 40;
export const MAX_FILTER_SEARCH = 200;
export const MAX_FILTER_LABELS = 50;
export const MAX_FILTER_MILESTONES = 50;

const keyOf = <T extends object>(options: T, value: unknown, fallback: keyof T) =>
  typeof value === "string" && Object.hasOwn(options, value) ? (value as keyof T) : fallback;

// Makes a setup out of anything, leaving out what this version doesn't know.
// Lists get a fixed order, so equal setups look the same.
export function readSetup(value: unknown): BoardSetup {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  const priorities = list(raw.priorities);
  const due = list(raw.due);
  return {
    search: typeof raw.search === "string" ? raw.search.trim() : "",
    groupBy: keyOf(GROUPS, raw.groupBy, "status"),
    orderBy: keyOf(ORDERS, raw.orderBy, "created"),
    layout: raw.layout === "list" ? "list" : "board",
    priorities: PRIORITIES.filter((p) => priorities.includes(p)),
    due: (Object.keys(DUE_FILTERS) as DueFilter[]).filter((d) => due.includes(d)),
    quiet: raw.quiet === true,
    blocked: raw.blocked === true,
    labels: Array.from(new Set(list(raw.labels))).sort(),
    milestones: Array.from(new Set(list(raw.milestones))).sort(),
  };
}

export const DEFAULT_SETUP = readSetup(null);

export const sameSetup = (a: BoardSetup, b: BoardSetup) => JSON.stringify(readSetup(a)) === JSON.stringify(readSetup(b));

// Labels have their own column, so that renaming a label can reach them.
export const setupFromRow = (row: { labels: string; setup: unknown }) =>
  readSetup({ ...(row.setup as object | null), labels: parseLabels(row.labels) });
