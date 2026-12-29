import { Ban, CornerDownRight, ListTree, Milestone } from "lucide-react";
import type { IssueView } from "@/lib/issue-view";
import { cn } from "@/lib/utils";

export function BlockedBadge({ blockedBy, compact }: { blockedBy: string[]; compact?: boolean }) {
  if (blockedBy.length === 0) return null;
  const text = `Blocked by ${blockedBy.join(", ")}`;
  return (
    <span
      title={text}
      aria-label={text}
      className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-medium text-red-800 dark:bg-red-950 dark:text-red-400"
    >
      <Ban className="h-3 w-3" />
      {!compact && "Blocked"}
    </span>
  );
}

export function SubtaskBadge({ subtasks }: { subtasks: IssueView["subtasks"] }) {
  if (!subtasks) return null;
  const { done, total } = subtasks;
  const text = `${done} of ${total} subtasks done`;
  return (
    <span
      title={text}
      aria-label={text}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-medium tabular-nums",
        done === total ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-400" : "bg-muted text-muted-foreground",
      )}
    >
      <ListTree className="h-3 w-3" /> {done}/{total}
    </span>
  );
}

export function MilestoneBadge({ name, className }: { name: string | null; className?: string }) {
  if (!name) return null;
  return (
    <span
      title={`Milestone: ${name}`}
      className={cn("inline-flex min-w-0 max-w-40 items-center gap-1 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground", className)}
    >
      <Milestone className="h-3 w-3 shrink-0" aria-hidden /> <span className="sr-only">Milestone </span>
      <span className="truncate">{name}</span>
    </span>
  );
}

export function ParentBadge({ parentId }: { parentId: string | null }) {
  if (!parentId) return null;
  return (
    <span title={`Subtask of ${parentId}`} className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap text-[11px] text-faint-foreground">
      <CornerDownRight className="h-3 w-3" aria-hidden /> <span className="sr-only">Subtask of </span>
      {parentId}
    </span>
  );
}
