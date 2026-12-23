import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { AuditAction, AuditChange } from "@/lib/audit-labels";

interface AuditEntry {
  action: AuditAction;
  // Left out when it is unknown who did it, such as for a wrong password.
  actor?: { id: string; name: string };
  target?: { id?: string; name: string };
  changes?: AuditChange[];
}

// Adds an audit entry. Pass the transaction that makes the change (or put this
// in the same `prisma.$transaction([...])`), so neither is saved without the
// other. Never pass passwords, or contact details: people who read the audit
// log may not be allowed to see the member list.
export function recordAudit(entry: AuditEntry, db: Prisma.TransactionClient = prisma) {
  return db.auditEvent.create({
    data: {
      action: entry.action,
      actorId: entry.actor?.id,
      actorName: entry.actor?.name,
      targetId: entry.target?.id,
      targetName: entry.target?.name,
      changes: entry.changes?.length ? entry.changes.map(({ field, from, to }) => ({ field, from: from ?? null, to: to ?? null })) : undefined,
    },
  });
}

// The fields whose value differs.
export function changedFields(before: Record<string, string | null | undefined>, after: Record<string, string | null | undefined>): AuditChange[] {
  return Array.from(new Set([...Object.keys(before), ...Object.keys(after)]))
    .filter((field) => (before[field] ?? null) !== (after[field] ?? null))
    .map((field) => ({ field, from: before[field] ?? null, to: after[field] ?? null }));
}
