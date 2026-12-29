import { prisma } from "@/lib/prisma";
import { getActivityReferenceNames } from "@/lib/data";
import { formatDay } from "@/lib/due-dates";
import { formatProgress } from "@/lib/project-status";
import { boldTg, boldSlack, escapeHtml, escapeMrkdwn, statusBadge, priorityBadge } from "@/lib/notify/render";

export interface FieldChange {
  field: string;
  from: string | null;
  to: string | null;
}

export interface ChangeText {
  tg: string;
  slack: string;
  plain: string;
}

// Without from and to, the line only says that the field was updated.
type Line = { label: string; from?: string; to?: string; badge?: (value: string) => string };

function render(lines: Line[]): ChangeText {
  const write = (bold: (s: string) => string, escape: (s: string) => string, badges: boolean) =>
    lines
      .map(({ label, from, to, badge }) => {
        if (from === undefined || to === undefined) return `${bold(label)} updated`;
        const show = badges && badge ? badge : (value: string) => value;
        return `${bold(label)}: ${escape(show(from))} → ${bold(show(to))}`;
      })
      .join("\n");
  const same = (value: string) => value;
  return { tg: write(boldTg, escapeHtml, true), slack: write(boldSlack, escapeMrkdwn, true), plain: write(same, same, false) };
}

const ISSUE_FIELD_LABELS: Record<string, string> = {
  title: "Title",
  description: "Description",
  status: "Status",
  priority: "Priority",
  assignees: "Assignees",
  milestoneId: "Milestone",
  cycleId: "Cycle",
  labels: "Labels",
  attachments: "Attachments",
  dueDate: "Due date",
  parentId: "Parent",
  blockedBy: "Blocked by",
  progress: "Progress",
};

const PROJECT_FIELD_LABELS: Record<string, string> = {
  name: "Name",
  description: "Description",
  status: "Status",
  priority: "Priority",
  leadId: "Lead",
  startDate: "Start date",
  targetDate: "Target date",
};

function formatDateValue(value: string | null): string {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function splitIds(value: string | null): string[] {
  return value ? value.split(",").filter(Boolean) : [];
}

async function resolveUserNames(ids: string[]): Promise<Map<string, string>> {
  if (ids.length === 0) return new Map();
  const users = await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
  return new Map(users.map((u) => [u.id, u.name]));
}

export async function formatIssueChanges(changes: FieldChange[]): Promise<ChangeText> {
  const userIds = changes
    .filter((c) => c.field === "assignees")
    .flatMap((c) => [...splitIds(c.from), ...splitIds(c.to)]);
  const names = await resolveUserNames(userIds);
  const linkNames = await getActivityReferenceNames(
    changes.filter((c) => c.field === "milestoneId" || c.field === "cycleId").map((c) => ({ field: c.field, fromValue: c.from, toValue: c.to })),
  );

  return render(
    changes.map((c) => {
      const label = ISSUE_FIELD_LABELS[c.field] ?? c.field;
      const line = { label, from: c.from ?? "—", to: c.to ?? "—" };

      if (c.field === "assignees") {
        const toNames = (value: string | null) => splitIds(value).map((id) => names.get(id) ?? "Unknown").join(", ") || "Unassigned";
        return { label, from: toNames(c.from), to: toNames(c.to) };
      }
      if (c.field === "status") return { ...line, badge: statusBadge };
      if (c.field === "priority") return { ...line, badge: priorityBadge };
      if (c.field === "dueDate") return { label, from: c.from ? formatDay(c.from) : "—", to: c.to ? formatDay(c.to) : "—" };
      if (c.field === "description") return { label };
      if (c.field === "progress") return { label, from: formatProgress(c.from), to: formatProgress(c.to) };
      if (c.field === "milestoneId" || c.field === "cycleId") {
        const toName = (id: string | null) => (id ? (linkNames[id] ?? "Unknown") : "—");
        return { label, from: toName(c.from), to: toName(c.to) };
      }
      if (c.field === "blockedBy") return { label, from: splitIds(c.from).join(", ") || "—", to: splitIds(c.to).join(", ") || "—" };
      return line;
    }),
  );
}

export async function formatProjectChanges(changes: FieldChange[]): Promise<ChangeText> {
  const userIds = changes.filter((c) => c.field === "leadId").flatMap((c) => [c.from, c.to].filter((v): v is string => Boolean(v)));
  const names = await resolveUserNames(userIds);

  return render(
    changes.map((c) => {
      const label = PROJECT_FIELD_LABELS[c.field] ?? c.field;
      const line = { label, from: c.from ?? "—", to: c.to ?? "—" };

      if (c.field === "leadId") {
        const toName = (id: string | null) => (id ? (names.get(id) ?? "Unknown") : "—");
        return { label, from: toName(c.from), to: toName(c.to) };
      }
      if (c.field === "status") return { ...line, badge: statusBadge };
      if (c.field === "priority") return { ...line, badge: priorityBadge };
      if (c.field === "startDate" || c.field === "targetDate") return { label, from: formatDateValue(c.from), to: formatDateValue(c.to) };
      if (c.field === "description") return { label };
      return line;
    }),
  );
}
