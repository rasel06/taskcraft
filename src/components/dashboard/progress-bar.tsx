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

export const partCount = (p: Progress, key: (typeof PROGRESS_PARTS)[number]["key"]) =>
  key === "waiting" ? p.total - p.done - p.started : p[key];

export const percentDone = (p: Progress) => {
  if (p.total === 0) return 0;
  // Only 100% when nothing is left.
  return p.done === p.total ? 100 : Math.min(99, Math.round((p.done / p.total) * 100));
};

// The numbers must be written next to it: the bar itself is only a picture.
export function ProgressBar({ progress, className }: { progress: Progress; className?: string }) {
  return (
    <span aria-hidden className={cn("flex h-2 gap-0.5 overflow-hidden rounded-full", className)}>
      {progress.total === 0 ? (
        <span className="flex-1 bg-muted" />
      ) : (
        PROGRESS_PARTS.map(({ key, color }) => {
          const count = partCount(progress, key);
          return count > 0 && <span key={key} className={color} style={{ flex: `${count} 0 0` }} />;
        })
      )}
    </span>
  );
}
