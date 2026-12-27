import { sendTelegramMessage } from "@/lib/notify/telegram";
import { sendSlackMessage } from "@/lib/notify/slack";
import { logNotification } from "@/lib/notify/log";
import type { NotifiableUser } from "@/lib/notify/recipients";
import { prisma } from "@/lib/prisma";
import { addToInbox, getMutes, type InboxEntry } from "@/lib/notify/inbox";

export { projectRecipients, issueRecipients, teamRecipients, singleRecipient } from "@/lib/notify/recipients";
export type { NotifiableUser } from "@/lib/notify/recipients";

export function appUrl(path: string) {
  const base = process.env.APP_URL || "http://localhost:3000";
  return `${base}${path}`;
}

export interface NotifyMessage {
  tg: string;
  slack: string;
  color?: string;
}

export interface NotifyContext {
  event: string;
  issueId?: string;
  commentId?: string;
  projectId?: string;
  actorId: string | null;
  // What each person's Inbox says. Its kind also decides which switch in their
  // notification settings applies, for the Inbox and for chat.
  inbox: (userId: string) => InboxEntry;
  // People who only get it in their Inbox.
  inboxOnly?: (string | null | undefined)[];
}

// Who may hear about a draft project, or null when it isn't a draft.
async function draftAudience(projectId: string | undefined): Promise<Set<string> | null> {
  if (!projectId) return null;
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { isDraft: true, creatorId: true, leadId: true, members: { select: { userId: true } } },
  });
  if (!project?.isDraft) return null;
  return new Set([project.leadId, ...project.members.map((m) => m.userId), ...(project.creatorId ? [project.creatorId] : [])]);
}

// Writes to everyone's Inbox, then sends to whichever chat channels are
// configured, leaving out what people turned off. Never
// throws - a Telegram/Slack outage must never fail the DB write that
// triggered the notification. Every chat attempt (per channel, per recipient)
// is written to NotificationLog for audit, regardless of outcome.
export async function dispatchNotification(
  recipients: NotifiableUser[],
  message: NotifyMessage,
  context: NotifyContext,
  // `only` is for bulk edits: an Inbox entry for each issue, but one chat message for all.
  options?: { skipSlack?: boolean; slackMentionOnly?: boolean; only?: "inbox" | "chat" },
) {
  // The Slack channel is shared, so drafts are never posted there.
  let audience: Set<string> | null;
  try {
    audience = await draftAudience(context.projectId);
  } catch (err) {
    console.error("[notify] could not check the project:", err);
    return;
  }
  if (audience) recipients = recipients.filter((user) => audience.has(user.id));

  const inboxIds = [...new Set([...recipients.map((u) => u.id), ...(context.inboxOnly ?? [])])].filter(
    (id): id is string => Boolean(id) && (!audience || audience.has(id!)),
  );
  let mutes: Awaited<ReturnType<typeof getMutes>>;
  try {
    mutes = await getMutes(inboxIds);
    if (options?.only !== "chat") {
      await addToInbox(
        inboxIds.map((userId) => ({ userId, ...context.inbox(userId) })).filter((entry) => !mutes(entry.userId, "inbox", entry.kind)),
        context,
      );
    }
  } catch (err) {
    console.error("[notify] inbox failed:", err);
    mutes ??= () => false;
  }
  if (options?.only === "inbox") return;
  recipients = recipients.filter((user) => !mutes(user.id, "chat", context.inbox(user.id).kind));

  const jobs: Promise<unknown>[] = [];
  const base = { event: context.event, issueId: context.issueId ?? null, projectId: context.projectId ?? null, message: message.tg, color: message.color };

  for (const user of recipients) {
    if (user.notifyTelegram && user.telegramChatId) {
      const target = user.telegramChatId;
      jobs.push(
        sendTelegramMessage(target, message.tg)
          .then(() => logNotification({ ...base, channel: "telegram", status: "sent", target, recipientId: user.id }))
          .catch((err) => {
            console.error(`[notify] telegram failed for user ${user.id}:`, err);
            return logNotification({ ...base, channel: "telegram", status: "failed", error: String(err), target, recipientId: user.id });
          }),
      );
    }
  }

  if (!options?.skipSlack && !audience) {
    const mentions = recipients.filter((u) => u.notifySlack && u.slackUserId).map((u) => `<@${u.slackUserId}>`);
    if (!options?.slackMentionOnly || mentions.length > 0) {
      const text = mentions.length ? `${mentions.join(" ")} ${message.slack}` : message.slack;
      jobs.push(
        sendSlackMessage(text, { color: message.color })
          .then(() => logNotification({ ...base, channel: "slack", status: "sent", message: text }))
          .catch((err) => {
            console.error("[notify] slack failed:", err);
            return logNotification({ ...base, channel: "slack", status: "failed", error: String(err), message: text });
          }),
      );
    }
  }

  await Promise.allSettled(jobs);
}
