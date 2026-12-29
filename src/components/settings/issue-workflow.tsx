"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowDown, ArrowUp, Check, GripVertical, Pencil, Plus, Star, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ProjectStatusIcon } from "@/components/shared/project-status-icon";
import {
  DeleteStatusDialog,
  StatusFormDialog,
  moveStatusId,
  useOptimisticStatusOrder,
  useStatusMutations,
} from "@/components/settings/workflow-statuses";
import {
  addIssueStatusPresetToProject,
  createIssueStatusPreset,
  deleteIssueStatusPreset,
  reorderIssueStatusPresets,
  setIssueStatusPresetPreselected,
  setIssueStatusProgress,
  updateIssueStatusPreset,
} from "@/actions/issue-status-presets";
import { callAction } from "@/lib/action-result";
import {
  PROJECT_STATUS_CATEGORIES,
  issueShares,
  type IssueStatusDef,
  type IssueStatusPresetDef,
  type ProjectStatusCategory,
} from "@/lib/project-status";
import type { StatusAccess } from "@/lib/policy";
import { cn } from "@/lib/utils";

const CATEGORY_LABEL: Record<string, string> = Object.fromEntries(PROJECT_STATUS_CATEGORIES.map((c) => [c.key, c.label]));

// HTML5 drag-to-reorder over a list of rows keyed by id.
function useRowDrag(ids: string[], onReorder: (next: string[]) => void, enabled: boolean) {
  const [dragId, setDragId] = React.useState<string | null>(null);
  const [overId, setOverId] = React.useState<string | null>(null);
  const rowProps = (id: string) =>
    enabled
      ? {
          draggable: true,
          onDragStart: (e: React.DragEvent) => {
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", id);
            setDragId(id);
          },
          onDragOver: (e: React.DragEvent) => {
            if (!dragId) return;
            e.preventDefault();
            setOverId(id);
          },
          onDragLeave: () => setOverId((cur) => (cur === id ? null : cur)),
          onDrop: (e: React.DragEvent) => {
            e.preventDefault();
            if (dragId) {
              const next = moveStatusId(ids, dragId, id);
              if (next.join() !== ids.join()) onReorder(next);
            }
            setDragId(null);
            setOverId(null);
          },
          onDragEnd: () => {
            setDragId(null);
            setOverId(null);
          },
        }
      : {};
  const rowState = (id: string) => ({ dragging: dragId === id, over: overId === id && dragId !== id });
  return { rowProps, rowState };
}

function IconButton({
  className,
  danger,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { danger?: boolean }) {
  return (
    <button
      type="button"
      className={cn(
        "flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40",
        danger && "hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-950/40",
        className,
      )}
      {...props}
    />
  );
}

// How much an issue in a status counts. Only statuses in progress have a
// percentage to set; without one it is automatic, shown in grey.
function StatusProgress({
  status,
  share,
  disabled,
  live,
  onChange,
}: {
  status: { name: string; category: ProjectStatusCategory; progress: number | null };
  // What it counts now, from 0 to 1.
  share: number;
  disabled?: boolean;
  // Reports every key, for a form that is saved later. Otherwise once, on leaving the field.
  live?: boolean;
  // Resolves to false when it wasn't saved.
  onChange: (progress: number | null) => void | Promise<boolean>;
}) {
  const [typed, setTyped] = React.useState<string | null>(null);
  const saved = status.progress === null ? "" : String(status.progress);
  const percent = Math.round(share * 100);

  if (status.category !== "started") {
    return (
      <span className="w-20 shrink-0 text-right text-xs tabular-nums text-muted-foreground" title="How far along an issue in this status is">
        {status.category === "canceled" ? "Not counted" : `${percent}%`}
      </span>
    );
  }

  const read = (text: string) => (text === "" ? null : Number(text));

  async function commit() {
    if (typed === null || read(typed) === status.progress) return setTyped(null);
    if ((await onChange(read(typed))) === false) setTyped(null);
  }

  return (
    <label
      className="flex w-20 shrink-0 items-center justify-end gap-1 text-xs text-muted-foreground"
      title="How far along an issue in this status is. Leave empty for automatic."
    >
      <input
        inputMode="numeric"
        aria-label={`Progress of ${status.name}`}
        disabled={disabled}
        // The automatic one shows until something is typed.
        placeholder={String(percent)}
        value={typed ?? saved}
        onChange={(e) => {
          const text = e.target.value.replace(/\D/g, "").slice(0, 2);
          if (live) onChange(read(text));
          else setTyped(text);
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          e.currentTarget.blur();
        }}
        className="h-7 w-10 rounded-md border border-input bg-background px-1.5 text-right text-xs tabular-nums text-foreground placeholder:text-faint-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
      />
      %
    </label>
  );
}

// ---- Preset library -------------------------------------------------

export function IssueStatusPresetLibrary({
  presets,
  usage,
  access,
}: {
  presets: IssueStatusPresetDef[];
  usage: Record<string, number>;
  access: StatusAccess;
}) {
  const router = useRouter();
  const { ordered, setOrder } = useOptimisticStatusOrder(presets);
  const [busy, setBusy] = React.useState(false);
  const [deleting, setDeleting] = React.useState<IssueStatusPresetDef | null>(null);

  async function run(action: () => Promise<unknown>, success?: string) {
    setBusy(true);
    try {
      await action();
      if (success) toast.success(success);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  const { rowProps, rowState } = useRowDrag(
    ordered.map((p) => p.id),
    (next) => {
      setOrder(next);
      run(() => callAction(reorderIssueStatusPresets(next)), "Order updated");
    },
    access.update && !busy,
  );

  return (
    <div className="flex max-w-3xl flex-col gap-3">
      <div className="flex items-start justify-between gap-4">
        <p className="text-sm text-muted-foreground">
          The statuses projects can use. Edits here apply to every project that uses the status. &ldquo;New projects&rdquo;
          marks the ones ticked by default when a project is created.
        </p>
        {access.create && (
          <StatusFormDialog
            kind="issue"
            title="New status preset"
            description="Projects can add it to their workflow once it exists."
            save={(input) => callAction(createIssueStatusPreset(input))}
            trigger={
              <Button variant="primary" size="sm" className="shrink-0">
                <Plus className="h-3.5 w-3.5" /> New status
              </Button>
            }
          />
        )}
      </div>

      <ol className={cn("flex flex-col gap-1.5", busy && "opacity-60")}>
        {ordered.map((p, i) => {
          const used = usage[p.id] ?? 0;
          const { dragging, over } = rowState(p.id);
          return (
            <li
              key={p.id}
              {...rowProps(p.id)}
              className={cn(
                "flex items-center gap-3 rounded-md border border-l-4 border-border bg-background px-3 py-2.5 text-sm",
                dragging && "opacity-50",
                over && "ring-2 ring-primary",
              )}
              style={{ borderLeftColor: p.color }}
            >
              {access.update && <GripVertical className="-ml-1 h-4 w-4 shrink-0 cursor-grab text-faint-foreground" />}
              <span className="w-4 text-xs tabular-nums text-faint-foreground">{i + 1}</span>
              <ProjectStatusIcon status={{ ...p, isDefault: false }} className="h-4 w-4" />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium text-foreground">{p.name}</span>
                <span className="text-xs text-faint-foreground">
                  {CATEGORY_LABEL[p.category]}
                  {p.category === "started" && p.progress !== null && `, starts at ${p.progress}%`} · {used === 0 ? "not used" : `used by ${used} project${used === 1 ? "" : "s"}`}
                </span>
              </div>
              <label className="flex items-center gap-2 text-xs text-muted-foreground" title="Ticked by default for new projects">
                New projects
                <Switch
                  checked={p.preselected}
                  disabled={!access.update || busy}
                  onCheckedChange={(v) => run(() => callAction(setIssueStatusPresetPreselected(p.id, v)))}
                />
              </label>
              <div className="flex items-center gap-1">
                {access.update && (
                  <StatusFormDialog
                    kind="issue"
                    status={p}
                    title="Edit status preset"
                    description={
                      used > 0
                        ? `Changes apply to the ${used} project${used === 1 ? "" : "s"} using it; a rename also renames the status on their issues. They keep their own percentage.`
                        : "Not used by any project yet."
                    }
                    save={(input) => callAction(updateIssueStatusPreset(p.id, input))}
                    trigger={
                      <IconButton title="Edit">
                        <Pencil className="h-3.5 w-3.5" />
                      </IconButton>
                    }
                  />
                )}
                {access.delete && (
                  <IconButton
                    danger
                    title={used > 0 ? "In use by projects — remove it from their workflows first" : "Delete"}
                    disabled={used > 0 || busy}
                    onClick={() => setDeleting(p)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </IconButton>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {access.update ? (
        <p className="text-xs text-faint-foreground">Drag rows to change the order used when picking statuses.</p>
      ) : (
        <p className="text-xs text-faint-foreground">Your role doesn&apos;t allow changing status presets.</p>
      )}

      <Dialog open={!!deleting} onOpenChange={(open) => !open && setDeleting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete &ldquo;{deleting?.name}&rdquo;?</DialogTitle>
            <DialogDescription>It will no longer be available to add to projects. This can&apos;t be undone.</DialogDescription>
          </DialogHeader>
          <DialogFooter className="justify-end">
            <Button variant="outline" onClick={() => setDeleting(null)} disabled={busy}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => {
                const target = deleting;
                setDeleting(null);
                if (target) run(() => callAction(deleteIssueStatusPreset(target.id)), `${target.name} deleted`);
              }}
            >
              Delete status
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ---- One project's workflow ------------------------------------------

export function ProjectWorkflowEditor({
  projectId,
  statuses,
  presets,
  usage,
  access,
}: {
  projectId: string;
  statuses: IssueStatusDef[];
  presets: IssueStatusPresetDef[];
  usage: Record<string, number>;
  access: StatusAccess;
}) {
  const router = useRouter();
  const { busy, reorder, makeDefault } = useStatusMutations("issue", projectId);
  const { ordered, setOrder } = useOptimisticStatusOrder(statuses);
  const [adding, setAdding] = React.useState(false);
  // By the order on screen, so it follows a drag at once.
  const shares = issueShares(ordered.map((s, position) => ({ ...s, position })));
  const available = presets.filter((p) => !statuses.some((s) => s.name.toLowerCase() === p.name.toLowerCase()));

  const { rowProps, rowState } = useRowDrag(
    ordered.map((s) => s.id),
    (next) => {
      setOrder(next);
      reorder(next);
    },
    access.update && !busy,
  );

  async function setProgress(statusId: string, progress: number | null) {
    try {
      await callAction(setIssueStatusProgress(projectId, statusId, progress));
      router.refresh();
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save the percentage");
      return false;
    }
  }

  async function add(presetId: string) {
    setAdding(true);
    try {
      await callAction(addIssueStatusPresetToProject(projectId, presetId));
      toast.success("Status added");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to add status");
    } finally {
      setAdding(false);
    }
  }

  return (
    <div className="flex max-w-3xl flex-col gap-3">
      <ol className={cn("flex flex-col gap-1.5", busy && "opacity-60")}>
        {ordered.map((s, i) => {
          const count = usage[s.name] ?? 0;
          const { dragging, over } = rowState(s.id);
          return (
            <li
              key={s.id}
              {...rowProps(s.id)}
              className={cn(
                "flex items-center gap-3 rounded-md border border-l-4 border-border bg-background px-3 py-2.5 text-sm",
                dragging && "opacity-50",
                over && "ring-2 ring-primary",
              )}
              style={{ borderLeftColor: s.color }}
            >
              {access.update && <GripVertical className="-ml-1 hidden h-4 w-4 shrink-0 cursor-grab text-faint-foreground sm:block" />}
              <span className="w-4 text-xs tabular-nums text-faint-foreground">{i + 1}</span>
              <ProjectStatusIcon status={s} className="h-4 w-4" />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-center gap-2">
                  <span className="truncate font-medium text-foreground">{s.name}</span>
                  {s.isDefault && (
                    <span className="rounded bg-primary-soft-bg px-1.5 py-0.5 text-[10px] font-medium text-primary-soft-text">
                      Default
                    </span>
                  )}
                </span>
                <span className="text-xs text-faint-foreground">
                  {CATEGORY_LABEL[s.category]} · {count} issue{count === 1 ? "" : "s"}
                </span>
              </div>
              <StatusProgress
                // Starts afresh when the saved one changes.
                key={String(s.progress)}
                status={s}
                share={shares.get(s.name) ?? 0}
                disabled={!access.update || busy}
                onChange={(progress) => setProgress(s.id, progress)}
              />
              <div className="flex items-center gap-1">
                {access.update && (
                  <IconButton
                    title={s.isDefault ? "Default status for new issues" : "Make default for new issues"}
                    disabled={s.isDefault || busy}
                    onClick={() => makeDefault(s)}
                  >
                    <Star className={cn("h-3.5 w-3.5", s.isDefault && "fill-amber-400 text-amber-400")} />
                  </IconButton>
                )}
                {access.delete && (
                  <DeleteStatusDialog
                    kind="issue"
                    projectId={projectId}
                    status={s}
                    statuses={ordered}
                    usage={count}
                    remove
                    trigger={
                      <IconButton danger title="Remove from project">
                        <Trash2 className="h-3.5 w-3.5" />
                      </IconButton>
                    }
                  />
                )}
              </div>
            </li>
          );
        })}
      </ol>

      <p className="text-xs text-faint-foreground">
        The percentages say how far along an issue is, unless it has its own, and make up the project&apos;s progress. Type one for a
        status in progress, or leave it empty for automatic: those split the way evenly by their order here. Cancelled issues don&apos;t
        count.
      </p>
      {access.update ? (
        <div className="flex flex-wrap items-center gap-3">
          <Select value="" onValueChange={add} disabled={adding || available.length === 0}>
            <SelectTrigger className="h-8 w-64 text-xs">
              <Plus className="h-3.5 w-3.5 text-muted-foreground" />
              <SelectValue placeholder={available.length ? "Add a status from presets" : "All presets are in use"} />
            </SelectTrigger>
            <SelectContent>
              {available.map((p) => (
                <SelectItem key={p.id} value={p.id} icon={<ProjectStatusIcon status={{ ...p, isDefault: false }} />}>
                  {p.name} <span className="text-faint-foreground">— {CATEGORY_LABEL[p.category]}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="text-xs text-faint-foreground">
            Drag to reorder columns · ★ sets where new issues start · names and colors are edited in Status presets.
          </span>
        </div>
      ) : (
        <p className="text-xs text-faint-foreground">Your role doesn&apos;t allow changing this workflow.</p>
      )}
    </div>
  );
}

// ---- Picker used when creating a project ------------------------------------------

export interface WorkflowSelection {
  presetIds: string[];
  defaultPresetId: string | null;
  // The percentages of statuses in progress, by preset id. Also of those not chosen.
  progress: Record<string, number | null>;
}

export function initialWorkflowSelection(presets: IssueStatusPresetDef[]): WorkflowSelection {
  const chosen = presets.filter((p) => p.preselected);
  const def = chosen.find((p) => p.category === "backlog") ?? chosen[0];
  return { presetIds: chosen.map((p) => p.id), defaultPresetId: def?.id ?? null, progress: presetProgress(presets) };
}

export const presetProgress = (presets: IssueStatusPresetDef[]) => Object.fromEntries(presets.map((p) => [p.id, p.progress]));

// The chosen statuses in column order, each with how far along it counts, and
// the others below. ★ picks where new issues start.
export function IssueWorkflowPicker({
  presets,
  value,
  onChange,
  disabled,
  locked = {},
  hint,
}: {
  presets: IssueStatusPresetDef[];
  value: WorkflowSelection;
  onChange: (next: WorkflowSelection) => void;
  disabled?: boolean;
  // Chosen statuses that can't be unticked, by preset id: a short note to show, and why.
  locked?: Record<string, { note: string; reason: string }>;
  // Shown instead of how to use the list.
  hint?: string;
}) {
  const ids = value.presetIds;
  const chosen = ids.flatMap((id) => {
    const preset = presets.find((p) => p.id === id);
    return preset ? [{ ...preset, progress: value.progress[id] ?? null }] : [];
  });
  const others = presets.filter((p) => !ids.includes(p.id));
  const shares = issueShares(chosen.map((p, position) => ({ ...p, position })));
  const reorder = (presetIds: string[]) => onChange({ ...value, presetIds });
  const { rowProps, rowState } = useRowDrag(ids, reorder, !disabled);

  function add(id: string) {
    // Before the first chosen status that comes later in the library.
    const rank = (x: string) => presets.findIndex((p) => p.id === x);
    const later = ids.findIndex((x) => rank(x) > rank(id));
    const at = later === -1 ? ids.length : later;
    onChange({ ...value, presetIds: [...ids.slice(0, at), id, ...ids.slice(at)], defaultPresetId: value.defaultPresetId ?? id });
  }

  function remove(id: string) {
    const presetIds = ids.filter((x) => x !== id);
    onChange({ ...value, presetIds, defaultPresetId: value.defaultPresetId === id ? (presetIds[0] ?? null) : value.defaultPresetId });
  }

  return (
    <div className="flex flex-col gap-2">
      <ol className="flex flex-col gap-1.5">
        {chosen.map((p, i) => {
          const isDefault = value.defaultPresetId === p.id;
          const { dragging, over } = rowState(p.id);
          return (
            <li
              key={p.id}
              {...rowProps(p.id)}
              className={cn(
                "flex items-center gap-2 rounded-md border border-input bg-background px-2.5 py-1.5 text-sm",
                dragging && "opacity-50",
                over && "ring-2 ring-primary",
              )}
            >
              {!disabled && <GripVertical className="-ml-1 hidden h-4 w-4 shrink-0 cursor-grab text-faint-foreground sm:block" />}
              <span className="w-4 shrink-0 text-xs tabular-nums text-faint-foreground">{i + 1}</span>
              <PickButton
                preset={p}
                on
                disabled={disabled || !!locked[p.id]}
                title={locked[p.id]?.reason}
                note={locked[p.id]?.note}
                onClick={() => remove(p.id)}
              />
              <StatusProgress
                live
                status={p}
                share={shares.get(p.name) ?? 0}
                disabled={disabled}
                onChange={(progress) => onChange({ ...value, progress: { ...value.progress, [p.id]: progress } })}
              />
              {!disabled && (
                <span className="flex shrink-0">
                  <IconButton title={`Move ${p.name} up`} disabled={i === 0} onClick={() => reorder(moveStatusId(ids, p.id, ids[i - 1]))}>
                    <ArrowUp className="h-3.5 w-3.5" />
                  </IconButton>
                  <IconButton title={`Move ${p.name} down`} disabled={i === ids.length - 1} onClick={() => reorder(moveStatusId(ids, p.id, ids[i + 1]))}>
                    <ArrowDown className="h-3.5 w-3.5" />
                  </IconButton>
                </span>
              )}
              <button
                type="button"
                disabled={disabled}
                title={isDefault ? "New issues start here" : "Make new issues start here"}
                onClick={() => onChange({ ...value, defaultPresetId: p.id })}
                className="shrink-0 rounded p-0.5 text-faint-foreground hover:text-amber-500"
              >
                <Star className={cn("h-3.5 w-3.5", isDefault && "fill-amber-400 text-amber-400")} />
              </button>
            </li>
          );
        })}
      </ol>
      {others.length > 0 && (
        <div className="grid gap-1.5 sm:grid-cols-2">
          {others.map((p) => (
            <div key={p.id} className="flex rounded-md border border-dashed border-border bg-muted/20 px-2.5 py-1.5 text-sm text-muted-foreground">
              <PickButton preset={p} disabled={disabled} onClick={() => add(p.id)} />
            </div>
          ))}
        </div>
      )}
      <p className="text-xs text-faint-foreground">
        {hint ??
          "Drag or use the arrows to change the order. ★ marks where new issues start. The percentages make up the project's progress. Type one for a status in progress, or leave it empty for automatic: those split the way evenly by their order."}
      </p>
    </div>
  );
}

function PickButton({
  preset,
  on = false,
  note,
  ...props
}: { preset: IssueStatusPresetDef; on?: boolean; note?: string } & Pick<React.ComponentProps<"button">, "disabled" | "title" | "onClick">) {
  return (
    <button type="button" role="checkbox" aria-checked={on} className="flex min-w-0 flex-1 items-center gap-2 text-left" {...props}>
      <span
        className={cn(
          "flex h-4 w-4 shrink-0 items-center justify-center rounded border",
          on ? "border-primary bg-primary text-primary-foreground" : "border-input",
        )}
      >
        {on && <Check className="h-3 w-3" />}
      </span>
      <ProjectStatusIcon status={{ ...preset, isDefault: false }} className="h-3.5 w-3.5" />
      <span className="flex min-w-0 flex-col sm:flex-row sm:items-baseline sm:gap-2">
        <span className={cn("truncate", on && "text-foreground")}>{preset.name}</span>
        {note && <span className="shrink-0 text-xs text-muted-foreground">{note}</span>}
      </span>
    </button>
  );
}
