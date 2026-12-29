import { getCurrentUser } from "@/lib/auth";
import { getAssignedIssues } from "@/lib/data";
import { Board } from "@/components/board/board";
import { ScopeBar } from "@/components/board/scope-bar";
import { PRIORITIES } from "@/lib/constants";
import { needsAttention } from "@/lib/dashboard";
import type { IssueView } from "@/lib/issue-view";
import type { BoardSetup } from "@/lib/saved-filters";
import { ListChecks } from "lucide-react";

// What the Dashboard's numbers link to: filters the board has itself, or a part
// of the issues.
const SHOW: Record<string, Partial<BoardSetup>> = {
  overdue: { due: ["overdue"] },
  soon: { due: ["soon"] },
  blocked: { blocked: true },
  quiet: { quiet: true },
};

function getScope(show: unknown, priority: unknown): { label: string; includes: (issue: IssueView) => boolean } | null {
  if (show === "open") return { label: "Open", includes: (i) => !i.closed };
  if (show === "attention") return { label: "Needs your attention", includes: needsAttention };
  if (!PRIORITIES.some((p) => p === priority)) return null;
  return {
    label: `Open, ${priority === "No priority" ? "no priority" : `${priority} priority`}`,
    includes: (i) => !i.closed && i.priority === priority,
  };
}

export default async function MyIssuesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [user, { show, priority }] = await Promise.all([getCurrentUser(), searchParams]);
  const all = user ? await getAssignedIssues(user) : [];
  const scope = getScope(show, priority);
  const issues = scope ? all.filter(scope.includes) : all;
  const preset = typeof show === "string" && Object.hasOwn(SHOW, show) ? show : "";

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <header className="flex items-center gap-2 border-b border-border px-5 py-3">
        <ListChecks className="h-4 w-4 text-muted-foreground" />
        <h1 className="text-sm font-semibold text-foreground">My Issues</h1>
      </header>
      {scope && <ScopeBar label={scope.label} count={issues.length} allHref="/my-issues" />}
      <Board key={scope?.label ?? preset} issues={issues} name="My issues" showProject initial={SHOW[preset]} />
    </div>
  );
}
