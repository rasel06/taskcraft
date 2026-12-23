import { Hourglass } from "lucide-react";
import type { IssueView } from "@/lib/issue-view";

const duration = (hours: number) => (hours < 48 ? `${hours}h` : `${Math.floor(hours / 24)}d`);

export function QuietBadge({ quiet, compact }: { quiet: IssueView["quiet"]; compact?: boolean }) {
  if (!quiet) return null;
  const text = `No activity for ${duration(quiet.hours)}`;
  return (
    <span
      title={`${text}. The limit for this priority is ${duration(quiet.limit)}.`}
      aria-label={text}
      className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-medium text-orange-800 dark:bg-orange-950 dark:text-orange-400"
    >
      <Hourglass className="h-3 w-3" />
      {compact ? duration(quiet.hours) : text}
    </span>
  );
}
