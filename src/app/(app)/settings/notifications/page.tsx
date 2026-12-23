import { NotificationPreferences } from "@/components/settings/notification-preferences";
import { TelegramConnectCard } from "@/components/settings/telegram-connect-card";
import { SlackConnectCard } from "@/components/settings/slack-connect-card";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { isTelegramConfigured } from "@/lib/notify/telegram";
import { isSlackConfigured } from "@/lib/notify/slack";

export default async function NotificationsPage() {
  const user = await getCurrentUser();
  const mutes = user ? await prisma.notificationMute.findMany({ where: { userId: user.id }, select: { channel: true, kind: true } }) : [];

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-4">
        <h1 className="text-sm font-semibold text-foreground">Notifications</h1>
        <NotificationPreferences muted={mutes.map((m) => `${m.channel}:${m.kind}`)} chat={isTelegramConfigured() || isSlackConfigured()} />
      </div>

      <div className="flex flex-col gap-3">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Chat notifications</h2>
        <TelegramConnectCard
          configured={isTelegramConfigured()}
          connected={Boolean(user?.telegramChatId)}
          notifyEnabled={user?.notifyTelegram ?? false}
        />
        <SlackConnectCard
          configured={isSlackConfigured()}
          slackUserId={user?.slackUserId ?? null}
          notifyEnabled={user?.notifySlack ?? true}
        />
      </div>
    </div>
  );
}
