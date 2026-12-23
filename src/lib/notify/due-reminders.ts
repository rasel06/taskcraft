import { prisma } from "@/lib/prisma";
import { getClosedIssueStatusLookup } from "@/lib/data";
import { addDays, dueLabel, fromDay, hourOfDay, toDay, today } from "@/lib/due-dates";
import { appUrl } from "@/lib/notify";
import { addToInbox, getMutes } from "@/lib/notify/inbox";
import { logNotification } from "@/lib/notify/log";
import { escapeHtml } from "@/lib/notify/render";
import { isTelegramConfigured, sendTelegramMessage, TelegramError } from "@/lib/notify/telegram";
import { projectWhere } from "@/lib/policy";

// Reminders go out from 9:00, Dhaka time. After a longer outage they are still
// sent until 18:00, but never in the evening or at night.
const FROM_HOUR = 9;
const UNTIL_HOUR = 18;
const CHECK_EVERY_MS = 10 * 60_000;
const MAX_LISTED = 15;

// Everything assigned to this person that is overdue, or due today or tomorrow.
async function dueIssues(user: { id: string; role: { permissions: string } | null }, day: string) {
  const issues = await prisma.issue.findMany({
    where: {
      dueDate: { lte: fromDay(addDays(day, 1)) },
      assignees: { some: { userId: user.id } },
      // They may have lost access to the project since they were assigned.
      project: projectWhere(user, "project.read"),
    },
    orderBy: [{ dueDate: "asc" }, { id: "asc" }],
    select: { id: true, title: true, status: true, dueDate: true, projectId: true, project: { select: { name: true } } },
  });
  const isClosed = await getClosedIssueStatusLookup(issues.map((i) => i.projectId));
  return issues.filter((i) => !isClosed(i.projectId, i.status));
}

function reminderText(issues: Awaited<ReturnType<typeof dueIssues>>, day: string) {
  const lines = issues.slice(0, MAX_LISTED).map((issue) => {
    const due = toDay(issue.dueDate)!;
    const title = issue.title.length > 80 ? `${issue.title.slice(0, 80)}…` : issue.title;
    const url = appUrl(`/projects/${issue.projectId}?issue=${encodeURIComponent(issue.id)}`);
    return `${due < day ? "🔴" : "🟡"} <a href="${escapeHtml(url)}">${escapeHtml(issue.id)}</a> ${escapeHtml(title)}\n<i>${dueLabel(due, day)} · ${escapeHtml(issue.project.name)}</i>`;
  });
  if (issues.length > MAX_LISTED) lines.push(`…and ${issues.length - MAX_LISTED} more in <a href="${escapeHtml(appUrl("/my-issues"))}">My Issues</a>`);
  return `⏰ <b>Due date reminder</b>\n\n${lines.join("\n\n")}`;
}

// One entry that counts what is due; My Issues has the details. It replaces an
// older one that wasn't read, so they don't pile up.
async function remindInInbox(userId: string, issues: Awaited<ReturnType<typeof dueIssues>>, day: string, now: Date) {
  const mine = { userId, kind: "due" };
  const midnight = new Date(`${day}T00:00:00+06:00`);
  // Already there when Telegram failed earlier today and this is another try.
  if ((await prisma.notification.count({ where: { ...mine, createdAt: { gte: midnight } } })) > 0) return;

  const count = (label: string, from: string, to: string) => {
    const n = issues.filter((i) => toDay(i.dueDate)! >= from && toDay(i.dueDate)! <= to).length;
    return n > 0 ? `${n} ${label}` : null;
  };
  const parts = [count("overdue", "", addDays(day, -1)), count("due today", day, day), count("due tomorrow", addDays(day, 1), addDays(day, 1))];
  await prisma.notification.deleteMany({ where: { ...mine, readAt: null } });
  await addToInbox([
    { userId, kind: "due", text: "", subject: "Due date reminder", body: parts.filter(Boolean).join(" · "), href: "/my-issues", createdAt: now },
  ]);
}

// Reminds everyone at most once a day, in their Inbox and on Telegram. Safe to call
// as often as you like, also from several servers at once. Returns how many Telegram messages were sent.
export async function sendDueReminders(now = new Date()): Promise<number> {
  const hour = hourOfDay(now);
  if (hour < FROM_HOUR || hour >= UNTIL_HOUR) return 0;

  const day = today(now);
  const notYet = { OR: [{ dueRemindedOn: null }, { dueRemindedOn: { lt: fromDay(day) } }] };
  const users = await prisma.user.findMany({
    where: notYet,
    select: { id: true, telegramChatId: true, notifyTelegram: true, dueRemindedOn: true, role: { select: { permissions: true } } },
  });

  let sent = 0;
  for (const user of users) {
    // Marked before sending: missing a reminder is better than repeating it.
    const claimed = await prisma.user.updateMany({ where: { id: user.id, ...notYet }, data: { dueRemindedOn: fromDay(day) } });
    if (claimed.count === 0) continue;

    try {
      const issues = await dueIssues(user, day);
      if (issues.length === 0) continue;
      const muted = await getMutes([user.id]);
      if (!muted(user.id, "inbox", "due")) await remindInInbox(user.id, issues, day, now);
      if (!isTelegramConfigured() || !user.notifyTelegram || !user.telegramChatId || muted(user.id, "chat", "due")) continue;
      const message = reminderText(issues, day);
      const log = { channel: "telegram" as const, event: "due_reminder", message, target: user.telegramChatId, recipientId: user.id };
      try {
        await sendTelegramMessage(user.telegramChatId, message);
      } catch (err) {
        // Telegram refused this message, for example because they blocked the bot.
        if (err instanceof TelegramError && err.permanent) {
          await logNotification({ ...log, status: "failed", error: String(err) });
          continue;
        }
        throw err;
      }
      sent++;
      await logNotification({ ...log, status: "sent" });
    } catch (err) {
      // Telegram or the database couldn't be reached: the next check tries again.
      console.error(`[reminders] failed for user ${user.id}:`, err);
      await prisma.user.update({ where: { id: user.id }, data: { dueRemindedOn: user.dueRemindedOn } }).catch(() => {});
    }
  }
  return sent;
}

export function startDueReminders() {
  async function check() {
    try {
      const sent = await sendDueReminders();
      if (sent > 0) console.log(`[reminders] sent ${sent} due date reminder${sent === 1 ? "" : "s"}`);
    } catch (err) {
      console.error("[reminders] check failed:", err);
    }
    setTimeout(check, CHECK_EVERY_MS).unref();
  }
  setTimeout(check, 30_000).unref();
}
