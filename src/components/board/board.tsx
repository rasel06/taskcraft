"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Search,
  ListFilter,
  ArrowUpDown,
  LayoutGrid,
  Rows3,
  Plus,
  X,
  MoreHorizontal,
  ArrowLeft,
  ArrowRight,
  Milestone,
  Star,
  Trash2,
  GripVertical,
  ChevronsDownUp,
  ChevronsUpDown,
  ListChecks,
} from "lucide-react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { BulkEditBar } from "@/components/board/bulk-edit-bar";
import { ExportMenu } from "@/components/shared/export-menu";
import { useMilestoneFilter } from "@/components/board/milestone-filter";
import { SavedFilters } from "@/components/board/saved-filters";
import { SelectableIssue } from "@/components/board/selectable-issue";
import { IssueCard } from "@/components/issue/issue-card";
import { useCollapsedIssues } from "@/hooks/use-collapsed-issues";
import { IssueRow } from "@/components/issue/issue-row";
import { StatusIcon } from "@/components/shared/status-icon";
import { PriorityIcon } from "@/components/shared/priority-icon";
import { updateIssue } from "@/actions/issues";
import { addIssueStatusPresetToProject } from "@/actions/issue-status-presets";
import { callAction } from "@/lib/action-result";
import { ProjectStatusIcon } from "@/components/shared/project-status-icon";
import { LabelDot } from "@/components/issue/labels";
import { exportTable, ISSUE_COLUMNS } from "@/lib/export";
import { dueState } from "@/lib/due-dates";
import { parseLabels } from "@/lib/labels";
import { MAX_BULK_ISSUES } from "@/lib/bulk-edit";
import { PRIORITIES } from "@/lib/constants";
import { DUE_FILTERS, GROUPS, NO_MILESTONE, ORDERS, type BoardSetup, type DueFilter, type GroupBy, type Layout, type OrderBy } from "@/lib/saved-filters";
import { useProjectIssueStatuses, useIssueStatusColumns } from "@/components/shared/issue-statuses-context";
import {
  DeleteStatusDialog,
  useStatusMutations,
  useOptimisticStatusOrder,
  moveStatusId,
} from "@/components/settings/workflow-statuses";
import type { IssueStatusDef } from "@/lib/project-status";
import type { StatusAccess } from "@/lib/policy";
import { cn } from "@/lib/utils";
import type { IssueView } from "@/lib/issue-view";
import type { MilestoneLite } from "@/lib/types";

const QUIET_FILTER = "Over time limit";
const BLOCKED_FILTER = "Blocked";

const PRIORITY_RANK: Record<string, number> = { Urgent: 0, High: 1, Medium: 2, Low: 3, "No priority": 4 };

function groupKeys(issue: IssueView, groupBy: GroupBy): string[] {
  if (groupBy === "status") return [issue.status];
  if (groupBy === "priority") return [issue.priority];
  if (groupBy === "milestone") return [issue.milestoneName ?? NO_MILESTONE];
  return issue.assignees.length > 0 ? issue.assignees.map((a) => a.name) : ["Unassigned"];
}

// With `projectId` (a project's own board) the columns are that project's
// workflow and can be managed by its admins. Without it (My Issues, team,
// cycle and view boards) issues from several projects are shown, so the columns
// are the merged status names of those projects and are read-only.
export function Board({
  issues,
  name,
  showProject = false,
  projectId,
  milestones,
  initial,
}: {
  issues: IssueView[];
  // What the page is about, for exported files.
  name: string;
  showProject?: boolean;
  projectId?: string;
  // The project's own, on a project's board.
  milestones?: MilestoneLite[];
  // Filters to start with. Give the board another key to start over with others.
  initial?: Partial<Pick<BoardSetup, "due" | "quiet" | "blocked">>;
}) {
  const router = useRouter();
  const [search, setSearch] = React.useState("");
  const [groupBy, setGroupBy] = React.useState<GroupBy>("status");
  const [orderBy, setOrderBy] = React.useState<OrderBy>("created");
  const [layout, setLayout] = React.useState<Layout>("board");
  const [dragIssueId, setDragIssueId] = React.useState<string | null>(null);
  const [priorityFilter, setPriorityFilter] = React.useState<string[]>([]);
  const [dueFilter, setDueFilter] = React.useState<DueFilter[]>(initial?.due ?? []);
  const [labelFilter, setLabelFilter] = React.useState<string[]>([]);
  const [milestoneFilter, setMilestoneFilter] = useMilestoneFilter();
  const [quietOnly, setQuietOnly] = React.useState(initial?.quiet ?? false);
  const [blockedOnly, setBlockedOnly] = React.useState(initial?.blocked ?? false);
  // Bulk edits: null unless issues are being selected.
  const [selectedIds, setSelectedIds] = React.useState<string[] | null>(null);
  const selecting = selectedIds !== null;
  // Filters that are on stay listed, so they can be turned off again.
  const labelNames = Array.from(new Set([...issues.flatMap((i) => parseLabels(i.labels)), ...labelFilter])).sort((a, b) => a.localeCompare(b));
  const milestoneNames = Array.from(
    new Set([...(milestones ?? []).map((m) => m.name), ...issues.flatMap((i) => i.milestoneName ?? []), ...milestoneFilter.filter((m) => m !== NO_MILESTONE)]),
  );
  // In the project's own order; from several projects, by name.
  if (!milestones) milestoneNames.sort((a, b) => a.localeCompare(b));
  const milestoneOptions = milestoneNames.length > 0 || milestoneFilter.length > 0 ? [...milestoneNames, NO_MILESTONE] : [];
  const { isCollapsed, toggle: toggleCollapsed, setMany: setCollapsed } = useCollapsedIssues();
  const project = useProjectIssueStatuses(projectId);
  const mergedColumns = useIssueStatusColumns(projectId ? [] : issues.map((i) => i.projectId));
  const canManage = !!projectId && project.access.update;
  const { ordered: statuses, setOrder } = useOptimisticStatusOrder(projectId ? project.statuses : mergedColumns);
  const { reorder } = useStatusMutations("issue", projectId);
  // Column drag (reordering statuses) is separate from card drag (moving an issue).
  const [dragStatusId, setDragStatusId] = React.useState<string | null>(null);
  const [overStatusKey, setOverStatusKey] = React.useState<string | null>(null);
  const canReorder = canManage && groupBy === "status";

  function dropStatusOn(targetName: string) {
    const target = statuses.find((s) => s.name === targetName);
    const dragged = dragStatusId;
    setDragStatusId(null);
    setOverStatusKey(null);
    if (!dragged || !target) return;
    const current = statuses.map((s) => s.id);
    const next = moveStatusId(current, dragged, target.id);
    if (next.join() === current.join()) return;
    setOrder(next);
    reorder(next);
  }

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = issues;
    if (q) {
      list = list.filter((i) => i.title.toLowerCase().includes(q) || i.id.toLowerCase().includes(q));
    }
    if (priorityFilter.length > 0) {
      list = list.filter((i) => priorityFilter.includes(i.priority));
    }
    if (dueFilter.length > 0) {
      list = list.filter((i) => (dueFilter as string[]).includes(dueState(i)));
    }
    if (labelFilter.length > 0) {
      list = list.filter((i) => parseLabels(i.labels).some((l) => labelFilter.includes(l)));
    }
    if (milestoneFilter.length > 0) {
      list = list.filter((i) => milestoneFilter.includes(i.milestoneName ?? NO_MILESTONE));
    }
    if (quietOnly) list = list.filter((i) => i.quiet);
    if (blockedOnly) list = list.filter((i) => i.blockedBy.length > 0);
    list = [...list].sort((a, b) => {
      // Issues without a due date come last.
      if (orderBy === "due") return (a.dueDate ?? "9").localeCompare(b.dueDate ?? "9");
      if (orderBy === "priority") return PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
      if (orderBy === "title") return a.title.localeCompare(b.title);
      return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
    return list;
  }, [issues, search, orderBy, priorityFilter, dueFilter, labelFilter, milestoneFilter, quietOnly, blockedOnly]);

  const groups = React.useMemo(() => {
    if (groupBy === "status") {
      const map = new Map<string, IssueView[]>();
      statuses.forEach((s) => map.set(s.name, []));
      filtered.forEach((issue) => {
        const key = issue.status;
        if (!map.has(key)) map.set(key, []);
        map.get(key)!.push(issue);
      });
      return Array.from(map.entries());
    }
    const map = new Map<string, IssueView[]>();
    filtered.forEach((issue) => {
      for (const key of groupKeys(issue, groupBy)) {
        if (!map.has(key)) map.set(key, []);
        map.get(key)!.push(issue);
      }
    });
    if (groupBy !== "milestone") return Array.from(map.entries());
    // Every milestone of the project, also those without issues, then the rest.
    const own = (milestones ?? []).map((m) => m.name).filter((m) => milestoneFilter.length === 0 || milestoneFilter.includes(m));
    const others = [...map.keys()].filter((m) => m !== NO_MILESTONE && !own.includes(m)).sort((a, b) => a.localeCompare(b));
    return [...new Set([...own, ...others, ...(map.has(NO_MILESTONE) ? [NO_MILESTONE] : [])])].map((m): [string, IssueView[]] => [m, map.get(m) ?? []]);
  }, [filtered, groupBy, statuses, milestones, milestoneFilter]);

  async function handleDrop(status: string) {
    if (!dragIssueId) return;
    const issue = issues.find((i) => i.id === dragIssueId);
    setDragIssueId(null);
    if (!issue || issue.status === status) return;
    try {
      await callAction(updateIssue(issue.id, { status }));
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to move issue");
    }
  }

  const selectable = filtered.filter((i) => i.canEdit);
  // Issues that a filter hides are left out, so nothing changes unseen.
  const selected = selectable.filter((i) => selectedIds?.includes(i.id));

  function toggleSelected(id: string) {
    setSelectedIds((prev) => (prev?.includes(id) ? prev.filter((x) => x !== id) : [...(prev ?? []), id]));
  }

  function selectAll() {
    setSelectedIds(selectable.slice(0, MAX_BULK_ISSUES).map((i) => i.id));
    if (selectable.length > MAX_BULK_ISSUES) toast.info(`Selected the first ${MAX_BULK_ISSUES}, the most you can change at once`);
  }

  function selection(issue: IssueView) {
    return {
      selecting,
      selected: !!selectedIds?.includes(issue.id),
      disabled: !issue.canEdit,
      label: `Select ${issue.id} ${issue.title}`,
      onToggle: () => toggleSelected(issue.id),
    };
  }

  function applySetup(setup: BoardSetup) {
    setSearch(setup.search);
    setGroupBy(setup.groupBy);
    setOrderBy(setup.orderBy);
    setLayout(setup.layout);
    setPriorityFilter(setup.priorities);
    setDueFilter(setup.due);
    setQuietOnly(setup.quiet);
    setBlockedOnly(setup.blocked);
    setLabelFilter(setup.labels);
    setMilestoneFilter(setup.milestones);
  }

  function togglePriority(p: string) {
    setPriorityFilter((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));
  }

  function toggleDue(key: DueFilter) {
    setDueFilter((prev) => (prev.includes(key) ? prev.filter((x) => x !== key) : [...prev, key]));
  }

  function toggleLabel(name: string) {
    setLabelFilter((prev) => (prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]));
  }

  function toggleMilestone(name: string) {
    setMilestoneFilter((prev) => (prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]));
  }

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="flex flex-col gap-2 border-b border-border px-4 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-56">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-faint-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search issues..."
            className="h-7 pl-7 text-xs"
          />
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs">
              <Plus className="h-3 w-3" /> Filter
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuLabel>Priority</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {PRIORITIES.map((p) => (
              <DropdownMenuCheckboxItem
                key={p}
                checked={priorityFilter.includes(p)}
                onCheckedChange={() => togglePriority(p)}
                onSelect={(e) => e.preventDefault()}
              >
                <span className="flex items-center gap-2">
                  <PriorityIcon priority={p} /> {p}
                </span>
              </DropdownMenuCheckboxItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Due date</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {(Object.keys(DUE_FILTERS) as DueFilter[]).map((key) => (
              <DropdownMenuCheckboxItem
                key={key}
                checked={dueFilter.includes(key)}
                onCheckedChange={() => toggleDue(key)}
                onSelect={(e) => e.preventDefault()}
              >
                {DUE_FILTERS[key]}
              </DropdownMenuCheckboxItem>
            ))}
            {(quietOnly || blockedOnly || issues.some((i) => i.quiet || i.blockedBy.length > 0)) && <DropdownMenuSeparator />}
            {(quietOnly || issues.some((i) => i.quiet)) && (
              <DropdownMenuCheckboxItem checked={quietOnly} onCheckedChange={setQuietOnly} onSelect={(e) => e.preventDefault()}>
                {QUIET_FILTER}
              </DropdownMenuCheckboxItem>
            )}
            {(blockedOnly || issues.some((i) => i.blockedBy.length > 0)) && (
              <DropdownMenuCheckboxItem checked={blockedOnly} onCheckedChange={setBlockedOnly} onSelect={(e) => e.preventDefault()}>
                {BLOCKED_FILTER}
              </DropdownMenuCheckboxItem>
            )}
            {milestoneOptions.length > 0 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>Milestone</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {milestoneOptions.map((name) => (
                  <DropdownMenuCheckboxItem
                    key={name}
                    checked={milestoneFilter.includes(name)}
                    onCheckedChange={() => toggleMilestone(name)}
                    onSelect={(e) => e.preventDefault()}
                  >
                    {name}
                  </DropdownMenuCheckboxItem>
                ))}
              </>
            )}
            {labelNames.length > 0 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel>Labels</DropdownMenuLabel>
                <DropdownMenuSeparator />
                {labelNames.map((name) => (
                  <DropdownMenuCheckboxItem
                    key={name}
                    checked={labelFilter.includes(name)}
                    onCheckedChange={() => toggleLabel(name)}
                    onSelect={(e) => e.preventDefault()}
                  >
                    <span className="flex items-center gap-2">
                      <LabelDot name={name} /> {name}
                    </span>
                  </DropdownMenuCheckboxItem>
                ))}
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
        <Select value={groupBy} onValueChange={(v) => setGroupBy(v as GroupBy)}>
          <SelectTrigger className="h-7 w-auto gap-1.5 text-xs">
            <ListFilter className="h-3.5 w-3.5 text-muted-foreground" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(GROUPS).map(([value, label]) => (
              <SelectItem key={value} value={value}>Group: {label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={orderBy} onValueChange={(v) => setOrderBy(v as OrderBy)}>
          <SelectTrigger className="h-7 w-auto gap-1.5 text-xs">
            <ArrowUpDown className="h-3.5 w-3.5 text-muted-foreground" />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(ORDERS).map(([value, label]) => (
              <SelectItem key={value} value={value}>Order: {label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <SavedFilters
          setup={{ search, groupBy, orderBy, layout, priorities: priorityFilter, due: dueFilter, quiet: quietOnly, blocked: blockedOnly, labels: labelFilter, milestones: milestoneFilter }}
          onApply={applySetup}
        />
        <div className="ml-auto flex items-center gap-1 rounded-md border border-input p-0.5">
          <button
            onClick={() => setLayout("board")}
            className={cn("rounded p-1", layout === "board" ? "bg-primary-soft-bg text-primary-soft-text" : "text-faint-foreground")}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => setLayout("list")}
            className={cn("rounded p-1", layout === "list" ? "bg-primary-soft-bg text-primary-soft-text" : "text-faint-foreground")}
          >
            <Rows3 className="h-3.5 w-3.5" />
          </button>
        </div>
        {layout === "board" && filtered.length > 0 && (() => {
          const ids = filtered.map((i) => i.id);
          // Cards default to collapsed, so offer "Expand all" until every card is open.
          const allExpanded = ids.every((id) => !isCollapsed(id));
          return (
            <Button
              variant="outline"
              size="sm"
              className="h-7 gap-1.5 text-xs"
              title={allExpanded ? "Collapse all cards" : "Expand all cards"}
              onClick={() => setCollapsed(ids, allExpanded)}
            >
              {allExpanded ? <ChevronsDownUp className="h-3.5 w-3.5" /> : <ChevronsUpDown className="h-3.5 w-3.5" />}
              {allExpanded ? "Collapse all" : "Expand all"}
            </Button>
          );
        })()}
        <ExportMenu className="h-7" print disabled={filtered.length === 0} table={() => exportTable(name, ISSUE_COLUMNS, filtered)} />
        {(selecting || selectable.length > 0) && (
          <Button
            variant={selecting ? "default" : "outline"}
            size="sm"
            className="h-7 gap-1.5 text-xs"
            title="Change several issues at once"
            aria-pressed={selecting}
            onClick={() => setSelectedIds(selecting ? null : [])}
          >
            <ListChecks className="h-3.5 w-3.5" /> Select
          </Button>
        )}
        <span className="whitespace-nowrap text-xs text-faint-foreground">{filtered.length} issues</span>
      </div>

      {(quietOnly || blockedOnly || priorityFilter.length + dueFilter.length + labelFilter.length + milestoneFilter.length > 0) && (
        <div className="flex flex-wrap items-center gap-1.5">
          {priorityFilter.map((p) => (
            <Badge key={p} variant="indigo" className="gap-1">
              <PriorityIcon priority={p} /> {p}
              <button onClick={() => togglePriority(p)} className="ml-0.5 hover:text-white">
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
          {dueFilter.map((key) => (
            <Badge key={key} variant="indigo" className="gap-1">
              {DUE_FILTERS[key]}
              <button onClick={() => toggleDue(key)} aria-label={`Remove filter ${DUE_FILTERS[key]}`} className="ml-0.5 hover:text-white">
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
          {[
            ...(quietOnly ? [{ key: "quiet", name: QUIET_FILTER, remove: () => setQuietOnly(false) }] : []),
            ...(blockedOnly ? [{ key: "blocked", name: BLOCKED_FILTER, remove: () => setBlockedOnly(false) }] : []),
            ...milestoneFilter.map((name) => ({ key: `milestone:${name}`, name, remove: () => toggleMilestone(name) })),
            ...labelFilter.map((name) => ({ key: `label:${name}`, name, remove: () => toggleLabel(name) })),
          ].map(({ key, name, remove }) => (
            <Badge key={key} variant="indigo" className="gap-1">
              {name}
              <button
                onClick={remove}
                aria-label={`Remove filter ${name}`}
                className="ml-0.5 hover:text-white"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
          <button
            onClick={() => {
              setPriorityFilter([]);
              setDueFilter([]);
              setLabelFilter([]);
              setMilestoneFilter([]);
              setQuietOnly(false);
              setBlockedOnly(false);
            }}
            className="text-xs text-faint-foreground hover:text-foreground">
            Clear
          </button>
        </div>
      )}
      </div>

      {layout === "list" ? (
        <div className="flex-1 overflow-y-auto">
          {filtered.length === 0 ? (
            <EmptyState />
          ) : (
            filtered.map((issue) => (
              <SelectableIssue key={issue.id} {...selection(issue)}>
                <IssueRow issue={issue} showProject={showProject} />
              </SelectableIssue>
            ))
          )}
        </div>
      ) : (
        <div className="flex flex-1 gap-3 overflow-x-auto p-3">
          {groups.map(([key, list]) => {
            const statusDef = groupBy === "status" ? statuses.find((s) => s.name === key) : undefined;
            const draggableColumn = canReorder && !!statusDef;
            return (
            <div
              key={key}
              onDragOver={(e) => {
                e.preventDefault();
                if (dragStatusId) setOverStatusKey(key);
              }}
              onDragLeave={() => setOverStatusKey((cur) => (cur === key ? null : cur))}
              onDrop={(e) => {
                e.preventDefault();
                if (dragStatusId) dropStatusOn(key);
                else if (groupBy === "status") handleDrop(key);
              }}
              className={cn(
                "flex w-72 shrink-0 flex-col rounded-md bg-muted/30 transition-shadow",
                statusDef && dragStatusId === statusDef.id && "opacity-50",
                dragStatusId && overStatusKey === key && statusDef?.id !== dragStatusId && "ring-2 ring-primary",
              )}
            >
              <div
                draggable={draggableColumn}
                onDragStart={(e) => {
                  if (!statusDef) return;
                  e.stopPropagation();
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", statusDef.id);
                  setDragStatusId(statusDef.id);
                }}
                onDragEnd={() => {
                  setDragStatusId(null);
                  setOverStatusKey(null);
                }}
                title={draggableColumn ? "Drag to reorder columns" : undefined}
                className={cn(
                  "group/col flex items-center gap-1.5 px-2 py-2 text-xs font-medium text-muted-foreground",
                  draggableColumn && "cursor-grab active:cursor-grabbing",
                )}
              >
                {draggableColumn && (
                  <GripVertical className="-ml-1 h-3.5 w-3.5 shrink-0 text-faint-foreground opacity-0 transition-opacity group-hover/col:opacity-100" />
                )}
                {groupBy === "status" && <StatusIcon status={key} projectId={projectId} />}
                {groupBy === "milestone" && <Milestone className="h-3.5 w-3.5 shrink-0" />}
                {key}
                <span className="ml-auto text-faint-foreground">{list.length}</span>
                {groupBy === "status" && !!projectId && (canManage || project.access.delete) && (
                  <StatusColumnMenu projectId={projectId} status={statusDef} statuses={statuses} access={project.access} />
                )}
              </div>
              <div className="flex flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2">
                {list.map((issue) => (
                  <div
                    key={issue.id}
                    draggable={issue.canEdit && !selecting}
                    onDragStart={() => setDragIssueId(issue.id)}
                  >
                    <SelectableIssue {...selection(issue)}>
                      <IssueCard
                        issue={issue}
                        showProject={showProject}
                        collapsed={isCollapsed(issue.id)}
                        onToggleCollapse={() => toggleCollapsed(issue.id)}
                      />
                    </SelectableIssue>
                  </div>
                ))}
              </div>
            </div>
            );
          })}
          {groupBy === "status" && canManage && projectId && (
            <AddStatusFromPresets projectId={projectId} statuses={statuses} />
          )}
        </div>
      )}

      {selecting && (
        <BulkEditBar
          selected={selected}
          milestones={milestones}
          allSelected={selected.length === Math.min(selectable.length, MAX_BULK_ISSUES)}
          onSelectAll={selectAll}
          onClear={() => setSelectedIds([])}
          onClose={() => setSelectedIds(null)}
        />
      )}
    </div>
  );
}

// Adds a status from the preset library as a new column.
function AddStatusFromPresets({ projectId, statuses }: { projectId: string; statuses: IssueStatusDef[] }) {
  const router = useRouter();
  const { presets } = useProjectIssueStatuses(projectId);
  const [busy, setBusy] = React.useState(false);
  const available = presets.filter((p) => !statuses.some((s) => s.name.toLowerCase() === p.name.toLowerCase()));

  async function add(presetId: string) {
    setBusy(true);
    try {
      await callAction(addIssueStatusPresetToProject(projectId, presetId));
      toast.success("Status added");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to add status");
    } finally {
      setBusy(false);
    }
  }

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          disabled={busy}
          className="flex h-9 w-48 shrink-0 items-center justify-center gap-1.5 rounded-md border border-dashed border-border text-xs text-muted-foreground hover:bg-muted/40 hover:text-foreground"
        >
          <Plus className="h-3.5 w-3.5" /> Add status
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-60">
        <DropdownMenuLabel>Add from status presets</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {available.length === 0 ? (
          <div className="px-2 py-1.5 text-xs text-muted-foreground">All presets are already on this board.</div>
        ) : (
          available.map((p) => (
            <DropdownMenuItem key={p.id} onSelect={() => add(p.id)}>
              <ProjectStatusIcon status={{ ...p, isDefault: false }} /> {p.name}
            </DropdownMenuItem>
          ))
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href={`/settings/projects/statuses?tab=presets`} className="text-xs text-muted-foreground">
            Manage status presets…
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// Column header menu for managing a project's issue status from its board.
// Only shows what the user's role allows; the server actions check it again.
// Names and colors are edited in the preset library.
function StatusColumnMenu({
  projectId,
  status,
  statuses,
  access,
}: {
  projectId: string;
  status?: IssueStatusDef;
  statuses: IssueStatusDef[];
  access: StatusAccess;
}) {
  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const { busy, move, makeDefault } = useStatusMutations("issue", projectId);
  // Issues can carry a status name that was removed from the workflow; nothing to manage then.
  if (!status) return null;
  const index = statuses.findIndex((s) => s.id === status.id);

  return (
    <>
      {/* Non-modal so opening a dialog from a menu item doesn't leave the page pointer-locked. */}
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            title="Manage status"
            disabled={busy}
            className="flex h-5 w-5 items-center justify-center rounded text-faint-foreground hover:bg-muted hover:text-foreground"
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {access.update && (
            <>
              <DropdownMenuItem disabled={index <= 0} onSelect={() => move(statuses, index, -1)}>
                <ArrowLeft className="h-3.5 w-3.5" /> Move left
              </DropdownMenuItem>
              <DropdownMenuItem disabled={index >= statuses.length - 1} onSelect={() => move(statuses, index, 1)}>
                <ArrowRight className="h-3.5 w-3.5" /> Move right
              </DropdownMenuItem>
              <DropdownMenuItem disabled={status.isDefault} onSelect={() => makeDefault(status)}>
                <Star className="h-3.5 w-3.5" /> {status.isDefault ? "Default for new issues" : "Make default"}
              </DropdownMenuItem>
            </>
          )}
          {access.update && access.delete && <DropdownMenuSeparator />}
          {access.delete && (
            <DropdownMenuItem onSelect={() => setDeleteOpen(true)} className="text-red-600 focus:text-red-600">
              <Trash2 className="h-3.5 w-3.5" /> Remove from project
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <DeleteStatusDialog
        kind="issue"
        projectId={projectId}
        status={status}
        statuses={statuses}
        remove
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
      />
    </>
  );
}

function EmptyState() {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-1 py-24 text-faint-foreground">
      <p className="text-sm">No issues found</p>
    </div>
  );
}
