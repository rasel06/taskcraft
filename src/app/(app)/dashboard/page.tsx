import Link from "next/link";
import { redirect } from "next/navigation";
import { Ban, CalendarClock, CircleDot, Gauge, Hourglass, TriangleAlert } from "lucide-react";
import { DueBadge } from "@/components/issue/due-date";
import { BlockedBadge } from "@/components/issue/link-badges";
import { QuietBadge } from "@/components/issue/quiet-badge";
import { PriorityIcon } from "@/components/shared/priority-icon";
import { StatusIcon } from "@/components/shared/status-icon";
import { getCurrentUser } from "@/lib/auth";
import { getDashboard, type DashboardProject } from "@/lib/dashboard";
import { formatDay } from "@/lib/due-dates";
import { cn } from "@/lib/utils";

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { counts, attention, attentionTotal, projects, projectTotal } = await getDashboard(user);

  const tiles = [
    { label: "Open", value: counts.open, icon: CircleDot, href: "/my-issues" },
    { label: "Overdue", value: counts.overdue, icon: TriangleAlert, href: "/my-issues?show=overdue", alert: "text-red-600 dark:text-red-400" },
    { label: "Due soon", value: counts.soon, icon: CalendarClock, href: "/my-issues?show=soon", alert: "text-amber-600 dark:text-amber-400" },
    { label: "Blocked", value: counts.blocked, icon: Ban, href: "/my-issues?show=blocked", alert: "text-red-600 dark:text-red-400" },
    { label: "Over time limit", value: counts.quiet, icon: Hourglass, href: "/my-issues?show=quiet", alert: "text-orange-600 dark:text-orange-400" },
  ];

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <header className="flex items-center gap-2 border-b border-border px-5 py-3">
        <Gauge className="h-4 w-4 text-muted-foreground" />
        <h1 className="text-sm font-semibold text-foreground">Dashboard</h1>
      </header>
      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="mx-auto flex max-w-6xl flex-col gap-6">
          <section aria-labelledby="my-issues" className="flex flex-col gap-2">
            <h2 id="my-issues" className="text-sm font-semibold text-foreground">Assigned to you</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {tiles.map(({ label, value, icon: Icon, href, alert }) => (
                <Link key={label} href={href} className="flex flex-col gap-1 rounded-md border border-border p-3 hover:border-input hover:bg-muted/40">
                  <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Icon className={cn("h-3.5 w-3.5", value > 0 && alert)} /> {label}
                  </span>
                  <span className="text-2xl font-semibold text-foreground">{value}</span>
                </Link>
              ))}
            </div>
          </section>

          <div className="grid items-start gap-6 lg:grid-cols-2">
            <section aria-labelledby="attention" className="flex min-w-0 flex-col gap-2">
              <h2 id="attention" className="text-sm font-semibold text-foreground">Needs your attention</h2>
              {attention.length === 0 ? (
                <Empty>Nothing is overdue, due soon, blocked or over its time limit.</Empty>
              ) : (
                <ul className="divide-y divide-border rounded-md border border-border">
                  {attention.map((issue) => (
                    <li key={issue.id}>
                      <Link
                        href={`/projects/${issue.projectId}?issue=${encodeURIComponent(issue.id)}`}
                        className="flex flex-col gap-1.5 px-3 py-2 hover:bg-muted/40"
                      >
                        <span className="flex min-w-0 items-center gap-2 text-sm">
                          <StatusIcon status={issue.status} projectId={issue.projectId} />
                          <span className="shrink-0 text-xs text-muted-foreground">{issue.id}</span>
                          <span className="min-w-0 flex-1 truncate text-foreground">{issue.title}</span>
                          <PriorityIcon priority={issue.priority} className="h-3.5 w-3.5" />
                        </span>
                        <span className="flex flex-wrap items-center gap-1.5 pl-6">
                          <DueBadge dueDate={issue.dueDate} closed={false} />
                          <BlockedBadge blockedBy={issue.blockedBy} />
                          <QuietBadge quiet={issue.quiet} />
                          <span className="truncate text-xs text-faint-foreground">{issue.projectName}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {attentionTotal > attention.length && <More href="/my-issues">{attentionTotal - attention.length} more in My Issues</More>}
            </section>

            <section aria-labelledby="projects" className="flex min-w-0 flex-col gap-2">
              <h2 id="projects" className="text-sm font-semibold text-foreground">Projects in progress</h2>
              {projects.length === 0 ? (
                <Empty>You can&apos;t see any unfinished projects.</Empty>
              ) : (
                <ul className="divide-y divide-border rounded-md border border-border">
                  {projects.map((project) => (
                    <li key={project.id}>
                      <ProjectProgress project={project} />
                    </li>
                  ))}
                </ul>
              )}
              {projectTotal > projects.length && <More href="/reports/projects">{projectTotal - projects.length} more in Reports</More>}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}

function ProjectProgress({ project: p }: { project: DashboardProject }) {
  const percent = p.total > 0 ? Math.round((p.done / p.total) * 100) : 0;
  return (
    <Link href={`/projects/${p.id}`} className="flex flex-col gap-1.5 px-3 py-2 hover:bg-muted/40">
      <span className="flex min-w-0 items-center gap-2 text-sm">
        <span className="shrink-0 text-xs text-muted-foreground">{p.teamIdentifier}</span>
        <span className="min-w-0 flex-1 truncate text-foreground">{p.name}</span>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
          {p.total > 0 ? `${p.done} of ${p.total} done · ${percent}%` : "No issues"}
        </span>
      </span>
      <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-primary-soft-bg">
        <span className="block h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
      </span>
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span>{p.status}</span>
        {p.overdue > 0 && (
          <span className="flex items-center gap-1">
            <TriangleAlert className="h-3 w-3 text-red-600 dark:text-red-400" /> {p.overdue} overdue
          </span>
        )}
        {p.blocked > 0 && (
          <span className="flex items-center gap-1">
            <Ban className="h-3 w-3 text-red-600 dark:text-red-400" /> {p.blocked} blocked
          </span>
        )}
        {p.targetDate && (
          <span className="flex items-center gap-1">
            {p.late && <TriangleAlert className="h-3 w-3 text-red-600 dark:text-red-400" />}
            {p.late ? "Target passed" : "Target"} {formatDay(p.targetDate)}
          </span>
        )}
      </span>
    </Link>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-md border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">{children}</p>;
}

function More({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="w-fit text-xs text-muted-foreground hover:text-foreground">
      {children}
    </Link>
  );
}
