import type { Prisma } from "@prisma/client";
import { TIME_ZONE, today } from "@/lib/due-dates";
import { projectWhere, type PolicyUser } from "@/lib/policy";
import { prisma } from "@/lib/prisma";

export const INBOX_PAGE_SIZE = 50;

export interface InboxItem {
  id: string;
  kind: string;
  actor: { name: string; avatarUrl: string | null } | null;
  mine: boolean;
  text: string;
  subject: string;
  body: string | null;
  href: string | null;
  read: boolean;
  when: string;
}

// Leaves out projects this person can't open any more.
function inboxWhere(user: NonNullable<PolicyUser>, unreadOnly: boolean): Prisma.NotificationWhereInput {
  return {
    userId: user.id,
    ...(unreadOnly && { readAt: null }),
    OR: [{ projectId: null }, { project: projectWhere(user, "project.read") }],
  };
}

export function countUnread(user: NonNullable<PolicyUser>): Promise<number> {
  return prisma.notification.count({ where: inboxWhere(user, true) });
}

function formatWhen(date: Date): string {
  const time = { timeZone: TIME_ZONE, hour: "numeric", minute: "2-digit" } as const;
  if (today(date) === today()) return date.toLocaleTimeString("en-US", time);
  const year = today(date).slice(0, 4) === today().slice(0, 4) ? {} : ({ year: "numeric" } as const);
  return date.toLocaleString("en-US", { ...time, ...year, month: "short", day: "numeric" });
}

export async function getInbox(user: NonNullable<PolicyUser>, options: { unreadOnly: boolean; page: number }) {
  const rows = await prisma.notification.findMany({
    where: inboxWhere(user, options.unreadOnly),
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: (options.page - 1) * INBOX_PAGE_SIZE,
    take: INBOX_PAGE_SIZE + 1,
    include: { actor: { select: { id: true, name: true, avatarUrl: true } } },
  });
  const items = rows.slice(0, INBOX_PAGE_SIZE).map(
    (n): InboxItem => ({
      id: n.id,
      kind: n.kind,
      actor: n.actor && { name: n.actor.name, avatarUrl: n.actor.avatarUrl },
      mine: n.actorId === user.id,
      text: n.text,
      subject: n.subject,
      body: n.body,
      href: n.href,
      read: n.readAt !== null,
      when: formatWhen(n.createdAt),
    }),
  );
  return { items, hasMore: rows.length > INBOX_PAGE_SIZE };
}
