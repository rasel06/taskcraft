"use client";

import * as React from "react";
import Link from "next/link";
import { CalendarClock, CheckCheck, Mail, MailOpen } from "lucide-react";
import { toast } from "sonner";
import { markAllNotificationsRead, setNotificationRead } from "@/actions/inbox";
import { inboxChanged } from "@/components/inbox/use-unread-count";
import { UserAvatar } from "@/components/shared/user-avatar";
import { Button } from "@/components/ui/button";
import { callAction } from "@/lib/action-result";
import type { InboxItem } from "@/lib/inbox";
import { cn } from "@/lib/utils";

async function attempt(action: () => Promise<unknown>) {
  try {
    await action();
    inboxChanged();
  } catch (err) {
    toast.error(err instanceof Error ? err.message : "Something went wrong");
  }
}

export function MarkAllReadButton() {
  const [pending, startTransition] = React.useTransition();
  return (
    <Button variant="outline" size="sm" disabled={pending} onClick={() => startTransition(() => attempt(() => callAction(markAllNotificationsRead())))}>
      <CheckCheck className="h-3.5 w-3.5" /> Mark all as read
    </Button>
  );
}

export function InboxRow({ item }: { item: InboxItem }) {
  const [pending, startTransition] = React.useTransition();
  const setRead = (read: boolean) => startTransition(() => attempt(() => callAction(setNotificationRead(item.id, read))));

  const content = (
    <>
      {item.kind === "due" ? (
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-400">
          <CalendarClock className="h-4 w-4" />
        </span>
      ) : (
        <UserAvatar user={item.actor} className="h-7 w-7 shrink-0" />
      )}
      <span className="min-w-0 flex-1">
        <span className="block break-words text-sm text-muted-foreground">
          {item.kind !== "due" && <span className="font-medium text-foreground">{item.mine ? "You" : (item.actor?.name ?? "Someone")}</span>} {item.text}{" "}
          <span className="font-medium text-foreground">{item.subject}</span>
        </span>
        {item.body && <span className="mt-0.5 line-clamp-3 whitespace-pre-line break-words text-xs text-muted-foreground">{item.body}</span>}
        <span className="mt-0.5 block text-xs text-faint-foreground">{item.when}</span>
      </span>
    </>
  );
  const className = "flex min-w-0 flex-1 items-start gap-3 py-3 pl-2";

  return (
    <li className={cn("flex items-start gap-1 border-b border-border px-3 hover:bg-muted/50", !item.read && "bg-primary-soft-bg/40", pending && "opacity-60")}>
      <span className="flex h-7 w-2 shrink-0 items-center pt-6">
        {!item.read && <span className="h-2 w-2 rounded-full bg-primary" aria-label="Unread" />}
      </span>
      {item.href ? (
        <Link href={item.href} className={className} onClick={() => !item.read && setRead(true)}>
          {content}
        </Link>
      ) : (
        <div className={className}>{content}</div>
      )}
      <button
        type="button"
        disabled={pending}
        onClick={() => setRead(!item.read)}
        title={item.read ? "Mark as unread" : "Mark as read"}
        className="mt-2.5 flex h-8 w-8 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
      >
        {item.read ? <Mail className="h-4 w-4" /> : <MailOpen className="h-4 w-4" />}
      </button>
    </li>
  );
}
