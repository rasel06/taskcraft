import Link from "next/link";
import { X } from "lucide-react";

// Says which part of the issues a page shows, after following a number on the Dashboard.
export function ScopeBar({ label, count, allHref }: { label: string; count: number; allHref: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-primary-soft-border bg-primary-soft-bg px-5 py-2 text-xs text-primary-soft-text">
      <span className="min-w-0">
        <span className="font-semibold">{label}</span>: {count} {count === 1 ? "issue" : "issues"}
      </span>
      <Link href={allHref} className="ml-auto flex items-center gap-1 rounded px-1.5 py-0.5 font-medium hover:underline">
        <X className="h-3 w-3" /> Show all issues
      </Link>
    </div>
  );
}
