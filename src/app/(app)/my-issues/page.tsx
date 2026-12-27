import { getCurrentUser } from "@/lib/auth";
import { getAssignedIssues } from "@/lib/data";
import { Board } from "@/components/board/board";
import type { BoardSetup } from "@/lib/saved-filters";
import { ListChecks } from "lucide-react";

// What the Dashboard's numbers link to.
const SHOW: Record<string, Partial<BoardSetup>> = {
  overdue: { due: ["overdue"] },
  soon: { due: ["soon"] },
  blocked: { blocked: true },
  quiet: { quiet: true },
};

export default async function MyIssuesPage({ searchParams }: { searchParams: Promise<{ show?: string | string[] }> }) {
  const [user, { show }] = await Promise.all([getCurrentUser(), searchParams]);
  const issues = user ? await getAssignedIssues(user) : [];
  const preset = typeof show === "string" && Object.hasOwn(SHOW, show) ? show : "";

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <header className="flex items-center gap-2 border-b border-border px-5 py-3">
        <ListChecks className="h-4 w-4 text-muted-foreground" />
        <h1 className="text-sm font-semibold text-foreground">My Issues</h1>
      </header>
      <Board key={preset} issues={issues} name="My issues" showProject initial={SHOW[preset]} />
    </div>
  );
}
