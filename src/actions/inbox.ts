"use server";

import { revalidatePath } from "next/cache";
import { UserError, reportErrors } from "@/lib/action-result";
import { getCurrentUser } from "@/lib/auth";
import { NOTIFICATION_CHANNELS, NOTIFICATION_KINDS, type NotificationChannel, type NotificationKind } from "@/lib/notify/kinds";
import { prisma } from "@/lib/prisma";

export const setNotificationRead = reportErrors(async function (id: string, read: boolean) {
  const user = await getCurrentUser();
  if (!user) throw new UserError("Not signed in");
  await prisma.notification.updateMany({ where: { id: String(id), userId: user.id }, data: { readAt: read ? new Date() : null } });
  revalidatePath("/inbox");
});

export const markAllNotificationsRead = reportErrors(async function () {
  const user = await getCurrentUser();
  if (!user) throw new UserError("Not signed in");
  await prisma.notification.updateMany({ where: { userId: user.id, readAt: null }, data: { readAt: new Date() } });
  revalidatePath("/inbox");
});

export const setNotificationPreference = reportErrors(async function (channel: NotificationChannel, kind: NotificationKind, enabled: boolean) {
  const user = await getCurrentUser();
  if (!user) throw new UserError("Not signed in");
  if (!NOTIFICATION_CHANNELS.includes(channel) || !NOTIFICATION_KINDS.some((k) => k.key === kind)) throw new UserError("Unknown notification setting");
  const mute = { userId: user.id, channel, kind };
  if (enabled) await prisma.notificationMute.deleteMany({ where: mute });
  else await prisma.notificationMute.upsert({ where: { userId_channel_kind: mute }, create: mute, update: {} });
  revalidatePath("/settings/notifications");
});
