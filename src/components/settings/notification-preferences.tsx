"use client";

import * as React from "react";
import { toast } from "sonner";
import { setNotificationPreference } from "@/actions/inbox";
import { Switch } from "@/components/ui/switch";
import { callAction } from "@/lib/action-result";
import { NOTIFICATION_KINDS, type NotificationChannel, type NotificationKind } from "@/lib/notify/kinds";

// `muted` holds what is turned off, as "channel:kind".
export function NotificationPreferences({ muted, chat }: { muted: string[]; chat: boolean }) {
  const [off, setOff] = React.useState(() => new Set(muted));
  const channels: { key: NotificationChannel; label: string }[] = [
    { key: "inbox", label: "Inbox" },
    ...(chat ? [{ key: "chat" as const, label: "Chat" }] : []),
  ];

  function show(id: string, enabled: boolean) {
    setOff((prev) => {
      const next = new Set(prev);
      if (enabled) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function toggle(channel: NotificationChannel, kind: NotificationKind, enabled: boolean) {
    const id = `${channel}:${kind}`;
    show(id, enabled);
    try {
      await callAction(setNotificationPreference(channel, kind, enabled));
    } catch (err) {
      show(id, !enabled);
      toast.error(err instanceof Error ? err.message : "Failed to update");
    }
  }

  return (
    <div className="max-w-xl rounded-md border border-border">
      <div className="flex items-center gap-3 border-b border-border px-3 py-2 text-xs font-medium text-muted-foreground">
        <span className="flex-1">Tell me about</span>
        {channels.map((c) => (
          <span key={c.key} className="w-12 text-center">
            {c.label}
          </span>
        ))}
      </div>
      {NOTIFICATION_KINDS.map((kind) => (
        <div key={kind.key} className="flex items-center gap-3 border-b border-border px-3 py-2.5 last:border-b-0">
          <div className="min-w-0 flex-1">
            <div className="text-sm text-foreground">{kind.label}</div>
            <div className="text-xs text-muted-foreground">{kind.description}</div>
          </div>
          {channels.map((c) => (
            <span key={c.key} className="flex w-12 justify-center">
              <Switch
                aria-label={`${kind.label}: ${c.label}`}
                checked={!off.has(`${c.key}:${kind.key}`)}
                onCheckedChange={(enabled) => toggle(c.key, kind.key, enabled)}
              />
            </span>
          ))}
        </div>
      ))}
      {chat && <p className="border-t border-border px-3 py-2 text-xs text-faint-foreground">Chat means Telegram messages and mentions in Slack. Connect them below.</p>}
    </div>
  );
}
