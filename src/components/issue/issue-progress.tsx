"use client";

import * as React from "react";
import type { IssueView } from "@/lib/issue-view";
import { percentOf, type IssueStanding } from "@/lib/project-status";
import { cn } from "@/lib/utils";

const percent = (share: number) => percentOf(share, 1);

// How far along an issue is, as a bar on its card. Cancelled issues don't count,
// so they have none.
export function IssueProgressBar({ issue, className }: { issue: IssueStanding; className?: string }) {
  if (issue.category === "canceled") return null;
  const value = percent(issue.share);
  return (
    <span title={`Progress: ${value}%`} className={cn("flex items-center gap-2", className)}>
      <span aria-hidden className="h-1 flex-1 overflow-hidden rounded-full bg-foreground/10">
        <span
          className={cn("block h-full rounded-full", issue.category === "completed" ? "bg-chart-closed" : "bg-chart-started")}
          style={{ width: `${value}%` }}
        />
      </span>
      <span className="text-[10px] font-medium tabular-nums text-muted-foreground">
        <span className="sr-only">Progress </span>
        {value}%
      </span>
    </span>
  );
}

// The same as a number, where there is no room. Only while in progress: the
// status says the rest.
export function IssueProgressBadge({ issue }: { issue: Pick<IssueView, "category" | "share"> }) {
  if (issue.category !== "started") return null;
  const value = percent(issue.share);
  return (
    <span title={`Progress: ${value}%`} className="shrink-0 text-[10px] font-medium tabular-nums text-muted-foreground">
      <span className="sr-only">Progress </span>
      {value}%
    </span>
  );
}

const STEP = 5;
const SAVE_AFTER_MS = 600;

// Sets an issue's own percentage. Saved once the slider rests, not at every step.
export function IssueProgressField({
  issue,
  automatic,
  disabled,
  onChange,
}: {
  issue: Pick<IssueView, "category" | "ownProgress">;
  // What it would be without a percentage of its own, from 0 to 1.
  automatic: number;
  disabled?: boolean;
  onChange: (progress: number | null) => Promise<unknown>;
}) {
  // What was picked, until the page has it. Undefined when nothing was.
  const [picked, setPicked] = React.useState<number | null>();
  const [, startSaving] = React.useTransition();
  const waiting = React.useRef<{ timer: ReturnType<typeof setTimeout>; save: () => void } | null>(null);

  // Closing the dialog right after moving the slider still saves it.
  React.useEffect(() => () => waiting.current?.save(), []);

  if (issue.category !== "started") {
    const text = {
      backlog: "0% until it's in progress",
      planned: "0% until it's in progress",
      completed: "100%",
      canceled: "Cancelled issues don't count",
    }[issue.category];
    return <span className="text-xs text-muted-foreground">{text}</span>;
  }

  function pick(value: number | null, after = SAVE_AFTER_MS) {
    if (waiting.current) clearTimeout(waiting.current.timer);
    setPicked(value);
    const save = () => {
      if (waiting.current) clearTimeout(waiting.current.timer);
      waiting.current = null;
      startSaving(async () => {
        setPicked(undefined);
        await onChange(value);
      });
    };
    waiting.current = { timer: setTimeout(save, after), save };
  }

  const own = picked === undefined ? issue.ownProgress : picked;
  const value = own ?? percent(automatic);
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <input
          type="range"
          aria-label="Progress"
          aria-valuetext={`${value}%${own === null ? ", automatic" : ""}`}
          min={0}
          max={100 - STEP}
          step={STEP}
          value={value}
          disabled={disabled}
          onChange={(e) => pick(Number(e.target.value))}
          className="h-4 min-w-0 flex-1 cursor-pointer accent-primary disabled:cursor-not-allowed disabled:opacity-60"
        />
        <span className="w-9 shrink-0 text-right text-xs font-medium tabular-nums text-foreground">{value}%</span>
      </div>
      {own === null || disabled ? (
        <span className="text-xs text-muted-foreground">{own === null ? "Automatic" : "Set by hand"}</span>
      ) : (
        <button
          type="button"
          onClick={() => pick(null, 0)}
          className="w-fit text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
        >
          Use automatic ({percent(automatic)}%)
        </button>
      )}
    </div>
  );
}
