import { getCurrentUser } from "@/lib/auth";
import { getIssueScope } from "@/lib/dashboard";
import { getAllVisibleIssues } from "@/lib/data";
import { Board } from "@/components/board/board";
import { ScopeBar } from "@/components/board/scope-bar";
import { LayoutGrid } from "lucide-react";

export default async function ViewsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [user, params] = await Promise.all([getCurrentUser(), searchParams]);
  const [all, scope] = await Promise.all([getAllVisibleIssues(user), getIssueScope(user, params)]);
  const issues = scope ? all.filter((i) => scope.ids.has(i.id)) : all;

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <header className="flex items-center gap-2 border-b border-border px-5 py-3">
        <LayoutGrid className="h-4 w-4 text-muted-foreground" />
        <h1 className="text-sm font-semibold text-foreground">All Issues</h1>
      </header>
      {scope && <ScopeBar label={scope.label} count={issues.length} allHref="/views" />}
      <Board key={scope?.label} issues={issues} name={scope ? scope.label : "All issues"} showProject />
    </div>
  );
}
