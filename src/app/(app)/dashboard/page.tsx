import Link from "next/link";
import { redirect } from "next/navigation";
import { Ban, CalendarClock, CircleCheck, CircleDot, Gauge, Hourglass, TriangleAlert } from "lucide-react";
import { PROGRESS_PARTS, ProgressBar, partCount, percentDone } from "@/components/dashboard/progress-bar";
import { WeeklyChart } from "@/components/dashboard/weekly-chart";
import { DueBadge } from "@/components/issue/due-date";
import { BlockedBadge } from "@/components/issue/link-badges";
import { QuietBadge } from "@/components/issue/quiet-badge";
import { PriorityIcon } from "@/components/shared/priority-icon";
import { StatusIcon } from "@/components/shared/status-icon";
import { getCurrentUser } from "@/lib/auth";
import { getDashboard, WEEKS, type Dashboard, type DashboardProject } from "@/lib/dashboard";
import { formatDay, today } from "@/lib/due-dates";
import type { IssueView } from "@/lib/issue-view";
import { cn } from "@/lib/utils";

const RED = "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-400";
const AMBER = "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-400";
const ORANGE = "bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-400";

export default async function DashboardPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const { counts, attention, attentionTotal, priorities, projects, projectTotal, progress, weeks } = await getDashboard(user);

  const tiles = [
    { label: "Open", value: counts.open, icon: CircleDot, href: "/my-issues", alert: "bg-primary-soft-bg text-primary-soft-text" },
    { label: "Overdue", value: counts.overdue, icon: TriangleAlert, href: "/my-issues?show=overdue", alert: RED },
    { label: "Due soon", value: counts.soon, icon: CalendarClock, href: "/my-issues?show=soon", alert: AMBER },
    { label: "Blocked", value: counts.blocked, icon: Ban, href: "/my-issues?show=blocked", alert: RED },
    { label: "Over time limit", value: counts.quiet, icon: Hourglass, href: "/my-issues?show=quiet", alert: ORANGE },
  ];

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <header className="flex items-center gap-2 border-b border-border px-5 py-3">
        <Gauge className="h-4 w-4 text-muted-foreground" />
        <h1 className="text-sm font-semibold text-foreground">Dashboard</h1>
        <span className="ml-auto text-xs text-muted-foreground">{formatDay(today())}</span>
      </header>
      <div className="flex-1 overflow-y-auto bg-muted/40 p-4 dark:bg-transparent sm:p-6">
        <div className="flex flex-col gap-4">
          <section aria-labelledby="my-issues" className="flex flex-col gap-3">
            <h2 id="my-issues" className="text-sm font-semibold text-foreground">Assigned to you</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              {tiles.map(({ label, value, icon: Icon, href, alert }) => (
                <Link
                  key={label}
                  href={href}
                  className="flex items-center gap-3 rounded-xl border border-border bg-background p-4 shadow-sm transition-colors hover:border-ring dark:border-input"
                >
                  <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg", value > 0 ? alert : "bg-muted text-muted-foreground")}>
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="text-2xl font-semibold leading-7 text-foreground">{value}</span>
                    <span className="text-xs text-muted-foreground">{label}</span>
                  </span>
                </Link>
              ))}
            </div>
          </section>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card id="weeks" title="New and closed issues" note={`Per week in all projects you can see, last ${WEEKS} weeks`} className="lg:col-span-2">
              {weeks.some((w) => w.created + w.closed > 0) ? <WeeklyChart weeks={weeks} /> : <Empty>No issues were created or closed in the last {WEEKS} weeks.</Empty>}
            </Card>
            <Card id="progress" title="Overall progress" note="All projects in progress together">
              {progress.total === 0 ? <Empty>There are no issues in unfinished projects yet.</Empty> : <OverallProgress progress={progress} />}
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card id="attention" title="Needs your attention" className="lg:col-span-2">
              <AttentionList issues={attention} />
              {attentionTotal > attention.length && <More href="/my-issues">{attentionTotal - attention.length} more in My Issues</More>}
            </Card>
            <Card id="priorities" title="Your open issues by priority">
              <PriorityBars priorities={priorities} />
            </Card>
          </div>

          <Card id="projects" title="Projects in progress">
            {projects.length === 0 ? (
              <Empty>You can&apos;t see any unfinished projects.</Empty>
            ) : (
              <>
                <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  {PROGRESS_PARTS.map((part) => (
                    <li key={part.key} className="flex items-center gap-1.5">
                      <span className={cn("h-2.5 w-2.5 rounded-sm", part.color)} /> {part.label}
                    </li>
                  ))}
                </ul>
                <ul className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
                  {projects.map((project) => (
                    <li key={project.id} className="min-w-0">
                      <ProjectCard project={project} />
                    </li>
                  ))}
                </ul>
              </>
            )}
            {projectTotal > projects.length && <More href="/reports/projects">{projectTotal - projects.length} more in Reports</More>}
          </Card>
        </div>
      </div>
    </div>
  );
}

function Card({ id, title, note, className, children }: { id: string; title: string; note?: string; className?: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className={cn("flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-background p-4 shadow-sm dark:border-input sm:p-5", className)}>
      <div className="flex flex-col gap-0.5">
        <h2 id={id} className="text-sm font-semibold text-foreground">{title}</h2>
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
      </div>
      {children}
    </section>
  );
}

function AttentionList({ issues }: { issues: IssueView[] }) {
  if (issues.length === 0) {
    return (
      <Empty>
        <CircleCheck className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
        Nothing is overdue, due soon, blocked or over its time limit.
      </Empty>
    );
  }
  return (
    <ul className="-mx-2 flex flex-col">
      {issues.map((issue) => (
        <li key={issue.id}>
          <Link href={`/projects/${issue.projectId}?issue=${encodeURIComponent(issue.id)}`} className="flex flex-col gap-1.5 rounded-lg px-2 py-2 hover:bg-muted">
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
              <span className="truncate text-xs text-muted-foreground">{issue.projectName}</span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}

function PriorityBars({ priorities }: { priorities: Dashboard["priorities"] }) {
  const max = Math.max(...priorities.map((p) => p.count));
  if (max === 0) return <Empty>You have no open issues.</Empty>;
  return (
    <ul className="flex flex-col gap-3">
      {priorities.map(({ priority, count }) => (
        <li key={priority} className="flex flex-col gap-1.5 text-xs">
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <PriorityIcon priority={priority} className="h-3.5 w-3.5" /> {priority}
          </span>
          <span className="flex h-4 items-center gap-2">
            {/* The number needs room too, so the longest bar stops short of the edge. */}
            {count > 0 && <span aria-hidden className="h-3 rounded-r bg-primary" style={{ width: `${(count / max) * 85}%` }} />}
            <span className="font-semibold tabular-nums text-foreground">{count}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

function OverallProgress({ progress }: { progress: Dashboard["progress"] }) {
  return (
    <>
      <p className="flex items-baseline gap-2">
        <span className="text-5xl font-semibold tracking-tight text-foreground">{percentDone(progress)}%</span>
        <span className="text-xs text-muted-foreground">
          {progress.done} of {progress.total} closed
        </span>
      </p>
      <ProgressBar progress={progress} className="h-3" />
      <ul className="flex flex-col divide-y divide-border text-xs dark:divide-input">
        {PROGRESS_PARTS.map((part) => (
          <li key={part.key} className="flex items-center gap-2 py-2">
            <span className={cn("h-2.5 w-2.5 rounded-sm", part.color)} />
            <span className="flex-1 text-muted-foreground">{part.label}</span>
            <span className="font-semibold tabular-nums text-foreground">{partCount(progress, part.key)}</span>
          </li>
        ))}
      </ul>
    </>
  );
}

function ProjectCard({ project: p }: { project: DashboardProject }) {
  return (
    <Link href={`/projects/${p.id}`} className="flex h-full flex-col gap-2.5 rounded-lg border border-border p-3 transition-colors hover:border-ring dark:border-input">
      <span className="flex min-w-0 items-center gap-2 text-sm">
        <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">{p.teamIdentifier}</span>
        <span className="min-w-0 flex-1 truncate font-medium text-foreground">{p.name}</span>
        {p.total > 0 && <span className="shrink-0 font-semibold tabular-nums text-foreground">{percentDone(p)}%</span>}
      </span>
      <ProgressBar progress={p} />
      <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span>{p.status}</span>
        <span>{p.total > 0 ? `${p.done} closed, ${p.started} in progress, ${partCount(p, "waiting")} not started` : "No issues"}</span>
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
  return (
    <p className="flex flex-1 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-input px-3 py-8 text-center text-xs text-muted-foreground">
      {children}
    </p>
  );
}

function More({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="w-fit text-xs text-muted-foreground hover:text-foreground">
      {children}
    </Link>
  );
}
