import Link from "next/link";
import { ScrollText } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { AUDIT_GROUPS, type AuditGroup } from "@/lib/audit-labels";
import { hasGrant } from "@/lib/policy";
import { cn } from "@/lib/utils";
import { AccessDenied } from "@/components/shared/access-denied";
import { AuditEvents } from "@/components/settings/audit-events";
import { AuditLogTable } from "@/components/settings/audit-log-table";

const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value) ?? "";

export default async function AuditLogPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await getCurrentUser();
  const allowed = hasGrant(user, "audit_log.read");
  const params = await searchParams;
  const showNotifications = one(params.tab) === "notifications";
  const group = Object.hasOwn(AUDIT_GROUPS, one(params.group)) ? (one(params.group) as AuditGroup) : null;
  const page = Math.min(1_000_000, Math.max(1, Math.trunc(Number(one(params.page))) || 1));

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <header className="flex items-center gap-2 border-b border-border px-5 py-3">
        <ScrollText className="h-4 w-4 text-muted-foreground" />
        <h1 className="text-sm font-semibold text-foreground">Audit log</h1>
        {allowed && (
          <nav aria-label="Audit log" className="ml-4 flex gap-1 text-xs">
            {[
              { href: "/audit-log", label: "Activity", active: !showNotifications },
              { href: "/audit-log?tab=notifications", label: "Notifications", active: showNotifications },
            ].map(({ href, label, active }) => (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn("rounded-md px-2.5 py-1 font-medium", active ? "bg-accent text-foreground" : "text-muted-foreground hover:text-foreground")}
              >
                {label}
              </Link>
            ))}
          </nav>
        )}
      </header>
      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        {!allowed ? (
          <AccessDenied message="You don't have permission to view the audit log." />
        ) : showNotifications ? (
          <SentNotifications />
        ) : (
          <AuditEvents q={one(params.q).trim().slice(0, 100)} group={group} page={page} />
        )}
      </div>
    </div>
  );
}

async function SentNotifications() {
  const logs = await prisma.notificationLog.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
    include: { recipient: { select: { id: true, name: true, avatarUrl: true } } },
  });
  if (logs.length === 0) {
    return (
      <p className="rounded-md border border-dashed border-border px-3 py-4 text-sm text-faint-foreground">
        No notifications have been sent yet.
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <p className="text-xs text-faint-foreground">
        Last {logs.length} notification{logs.length === 1 ? "" : "s"} sent
      </p>
      <AuditLogTable
        logs={logs.map((log) => ({
          id: log.id,
          channel: log.channel,
          event: log.event,
          status: log.status,
          error: log.error,
          message: log.message,
          createdAt: log.createdAt.toISOString(),
          recipient: log.recipient,
        }))}
      />
    </div>
  );
}
