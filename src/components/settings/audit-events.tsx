import Link from "next/link";
import { Search } from "lucide-react";
import type { Prisma } from "@prisma/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { AUDIT_ACTIONS, AUDIT_GROUPS, actionsInGroup, type AuditAction, type AuditChange, type AuditGroup } from "@/lib/audit-labels";
import { SCOPE_LABELS, actionName } from "@/lib/grant-labels";
import { ACTION_KEYS, type ActionKey, type Scope } from "@/lib/grants";
import { prisma } from "@/lib/prisma";

const PAGE_SIZE = 50;

// One clock for everyone, so two people reading the same entry see the same time.
const time = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "medium", timeZone: "Asia/Dhaka" });

const isGrant = (field: string): field is ActionKey => (ACTION_KEYS as string[]).includes(field);

function describe({ field, from, to }: AuditChange) {
  const grant = isGrant(field);
  const show = (value: string) => (grant ? (SCOPE_LABELS[value as Scope] ?? value) : value);
  const label = grant ? actionName(field) : field[0].toUpperCase() + field.slice(1);
  // Contact details are recorded without their values.
  if (!from && !to) return grant || field === "role" ? `${label}: none` : `${label} changed`;
  if (!from) return `${label}: ${show(to!)}`;
  if (!to) return `${label}: was ${show(from)}`;
  return `${label}: ${show(from)} → ${show(to)}`;
}

export async function AuditEvents({ q, group, page }: { q: string; group: AuditGroup | null; page: number }) {
  const contains = { contains: q, mode: "insensitive" as const };
  const where: Prisma.AuditEventWhereInput = {
    ...(group ? { action: { in: actionsInGroup(group) } } : {}),
    ...(q ? { OR: [{ actorName: contains }, { targetName: contains }] } : {}),
  };
  const total = await prisma.auditEvent.count({ where });
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const current = Math.min(page, pages);
  const events = await prisma.auditEvent.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (current - 1) * PAGE_SIZE,
    take: PAGE_SIZE,
  });

  const pageHref = (n: number) => ({ pathname: "/audit-log", query: { ...(q && { q }), ...(group && { group }), page: n } });

  return (
    <div className="flex flex-col gap-3">
      <form action="/audit-log" className="flex flex-wrap items-center gap-2 print:hidden">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-faint-foreground" />
          <Input name="q" defaultValue={q} placeholder="Search person or item..." aria-label="Search person or item" className="pl-7" />
        </div>
        <select
          name="group"
          defaultValue={group ?? ""}
          aria-label="Type of event"
          className="h-8 rounded-md border border-border bg-background px-2 text-sm text-foreground"
        >
          <option value="">All events</option>
          {Object.entries(AUDIT_GROUPS).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
        <Button type="submit" variant="outline" size="sm">
          Show
        </Button>
        {(q || group) && (
          <Link href="/audit-log" className="text-xs font-medium text-primary-soft-text hover:underline">
            Clear
          </Link>
        )}
      </form>

      <div className="overflow-x-auto rounded-md border border-border">
        <table className="w-full text-left text-xs">
          <thead className="bg-muted/40 text-muted-foreground">
            <tr>
              {["Time (Dhaka)", "Who", "What", "Item", "Details"].map((heading) => (
                <th key={heading} className="whitespace-nowrap px-3 py-2 font-medium">
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {events.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-faint-foreground">
                  {q || group ? "Nothing matches your search." : "Nothing recorded yet."}
                </td>
              </tr>
            )}
            {events.map((event) => {
              const changes = (event.changes ?? []) as unknown as AuditChange[];
              return (
                <tr key={event.id} className="border-t border-border align-top">
                  <td className="whitespace-nowrap px-3 py-2 text-faint-foreground">{time.format(event.createdAt)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-foreground">
                    {event.actorName ?? <span className="text-faint-foreground">Unknown</span>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-foreground">
                    {AUDIT_ACTIONS[event.action as AuditAction]?.label ?? event.action}
                  </td>
                  <td className="max-w-60 break-words px-3 py-2 text-foreground">{event.targetName ?? "—"}</td>
                  <td className="min-w-48 px-3 py-2 text-muted-foreground">
                    {changes.length > 3 ? (
                      <details>
                        <summary className="cursor-pointer">{changes.length} changes</summary>
                        {changes.map((change) => (
                          <div key={change.field}>{describe(change)}</div>
                        ))}
                      </details>
                    ) : (
                      changes.map((change) => <div key={change.field}>{describe(change)}</div>)
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>
          {total} event{total === 1 ? "" : "s"}
        </span>
        {pages > 1 && (
          <span className="flex items-center gap-3">
            {current > 1 && <Link href={pageHref(current - 1)} className="hover:text-foreground hover:underline">Newer</Link>}
            Page {current} of {pages}
            {current < pages && <Link href={pageHref(current + 1)} className="hover:text-foreground hover:underline">Older</Link>}
          </span>
        )}
      </div>
    </div>
  );
}
