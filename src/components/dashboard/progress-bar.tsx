import Link from "next/link";
import { percentOf } from "@/lib/project-status";
import { cn } from "@/lib/utils";

export interface Progress {
  total: number;
  done: number;
  started: number;
  partial: number;
}

export const PROGRESS_PARTS = [
  { key: "done", label: "Closed", color: "bg-chart-closed" },
  { key: "started", label: "In progress", color: "bg-chart-started" },
  { key: "waiting", label: "Not started", color: "bg-input" },
] as const;

type PartKey = (typeof PROGRESS_PARTS)[number]["key"];

export const partCount = (p: Progress, key: PartKey) =>
  key === "waiting" ? p.total - p.done - p.started : p[key];

export const percentDone = (p: Progress) => percentOf(p.done + p.partial, p.total);

// The solid part is as long as the percentage: closed issues, then what the ones
// in progress count for. The rest of those is pale.
// The numbers, and with `href` the links too, must be written next to it: the
// bar itself is only for the eye and the mouse.
export function ProgressBar({ progress, className, href }: { progress: Progress; className?: string; href?: (part: PartKey) => string }) {
  return (
    <span aria-hidden className={cn("flex h-2 gap-0.5 overflow-hidden rounded-full", className)}>
      {progress.total === 0 ? (
        <span className="flex-1 bg-muted" />
      ) : (
        PROGRESS_PARTS.map(({ key, label, color }) => {
          const count = partCount(progress, key);
          if (count === 0) return null;
          const style = { flex: `${count} 0 0` };
          const filled = key === "started" && (
            <span className="block h-full bg-chart-started" style={{ width: `${(progress.partial / count) * 100}%` }} />
          );
          const fill = key === "started" ? "bg-chart-started/30" : color;
          return href ? (
            <Link key={key} href={href(key)} tabIndex={-1} title={`${label}: ${count}`} className={cn(fill, "hover:brightness-110")} style={style}>
              {filled}
            </Link>
          ) : (
            <span key={key} className={fill} style={style}>
              {filled}
            </span>
          );
        })
      )}
    </span>
  );
}
