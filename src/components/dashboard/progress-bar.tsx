import Link from "next/link";
import { cn } from "@/lib/utils";

export interface Progress {
  total: number;
  done: number;
  started: number;
}

export const PROGRESS_PARTS = [
  { key: "done", label: "Closed", color: "bg-chart-closed" },
  { key: "started", label: "In progress", color: "bg-chart-started" },
  { key: "waiting", label: "Not started", color: "bg-input" },
] as const;

type PartKey = (typeof PROGRESS_PARTS)[number]["key"];

export const partCount = (p: Progress, key: PartKey) =>
  key === "waiting" ? p.total - p.done - p.started : p[key];

export const percentDone = (p: Progress) => {
  if (p.total === 0) return 0;
  // Only 100% when nothing is left.
  return p.done === p.total ? 100 : Math.min(99, Math.round((p.done / p.total) * 100));
};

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
          return href ? (
            <Link key={key} href={href(key)} tabIndex={-1} title={`${label}: ${count}`} className={cn(color, "hover:brightness-110")} style={style} />
          ) : (
            <span key={key} className={color} style={style} />
          );
        })
      )}
    </span>
  );
}
