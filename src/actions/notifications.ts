"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { createTelegramLinkToken, telegramLinkUrl, disconnectTelegram, isTelegramConfigured } from "@/lib/notify/telegram";
import { sendSlackMessage, isSlackConfigured } from "@/lib/notify/slack";
import { UserError, reportErrors } from "@/lib/action-result";

export const generateTelegramLinkCode = reportErrors(async function () {
  const user = await getCurrentUser();
  if (!user) throw new UserError("Not signed in");
  if (!isTelegramConfigured()) throw new UserError("Telegram isn't configured for this workspace yet.");

  const code = await createTelegramLinkToken(user.id);
  return { code, linkUrl: telegramLinkUrl(code) };
});

export const disconnectTelegramAccount = reportErrors(async function () {
  const user = await getCurrentUser();
  if (!user) throw new UserError("Not signed in");
  await disconnectTelegram(user.id);
  revalidatePath("/settings/notifications");
});

export const setTelegramNotifications = reportErrors(async function (enabled: boolean) {
  const user = await getCurrentUser();
  if (!user) throw new UserError("Not signed in");
  await prisma.user.update({ where: { id: user.id }, data: { notifyTelegram: enabled } });
  revalidatePath("/settings/notifications");
});

export const sendSlackTestMessage = reportErrors(async function () {
  const user = await getCurrentUser();
  if (!user) throw new UserError("Not signed in");
  if (!isSlackConfigured()) throw new UserError("Slack isn't configured for this workspace yet.");
  const mention = user.slackUserId ? `<@${user.slackUserId}> ` : "";
  try {
    await sendSlackMessage(`${mention}👋 Test message from TaskCraft, triggered by ${user.name}.`);
  } catch (err) {
    console.error(err);
    throw new UserError("Slack didn't accept the message. Check the webhook URL.");
  }
});

export const setSlackUserId = reportErrors(async function (slackUserId: string | null) {
  const user = await getCurrentUser();
  if (!user) throw new UserError("Not signed in");

  const trimmed = slackUserId?.trim() || null;
  if (trimmed && !/^[UW][A-Z0-9]{2,}$/i.test(trimmed)) {
    throw new UserError("That doesn't look like a Slack member ID (should look like U0123ABCDE).");
  }

  await prisma.user.update({ where: { id: user.id }, data: { slackUserId: trimmed } });
  revalidatePath("/settings/notifications");
});

export const setSlackNotifications = reportErrors(async function (enabled: boolean) {
  const user = await getCurrentUser();
  if (!user) throw new UserError("Not signed in");
  await prisma.user.update({ where: { id: user.id }, data: { notifySlack: enabled } });
  revalidatePath("/settings/notifications");
});
