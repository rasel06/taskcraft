import { prisma } from "@/lib/prisma";
import type { NotificationChannel, NotificationKind } from "@/lib/notify/kinds";

export interface InboxEntry {
  kind: NotificationKind;
  // Follows the name of whoever did it: "commented on".
  text: string;
  subject: string;
  body?: string | null;
  href: string | null;
}

export async function getMutes(userIds: string[]) {
  const rows = await prisma.notificationMute.findMany({ where: { userId: { in: userIds } } });
  const muted = new Set(rows.map((r) => `${r.userId}:${r.channel}:${r.kind}`));
  return (userId: string, channel: NotificationChannel, kind: NotificationKind) => muted.has(`${userId}:${channel}:${kind}`);
}

export async function addToInbox(
  entries: (InboxEntry & { userId: string; createdAt?: Date })[],
  about: { actorId?: string | null; issueId?: string; commentId?: string; projectId?: string } = {},
) {
  await prisma.notification.createMany({
    data: entries.map((entry) => ({
      ...entry,
      actorId: about.actorId ?? null,
      issueId: about.issueId ?? null,
      commentId: about.commentId ?? null,
      projectId: about.projectId ?? null,
      // What you did yourself is listed, but isn't news to you.
      readAt: entry.userId === about.actorId ? new Date() : null,
    })),
  });
}
