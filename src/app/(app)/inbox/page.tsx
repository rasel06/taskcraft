import Link from "next/link";
import { redirect } from "next/navigation";
import { Inbox as InboxIcon, Settings } from "lucide-react";
import { InboxRow, MarkAllReadButton } from "@/components/inbox/inbox-list";
import { getCurrentUser } from "@/lib/auth";
import { countUnread, getInbox } from "@/lib/inbox";
import { cn } from "@/lib/utils";

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ view?: string; page?: string }> }) {
  const [user, params] = await Promise.all([getCurrentUser(), searchParams]);
  if (!user) redirect("/login");

  const all = params.view === "all";
  const page = Math.min(Math.max(Math.trunc(Number(params.page)) || 1, 1), 1000);
  const [{ items, hasMore }, unread] = await Promise.all([getInbox(user, { unreadOnly: !all, page }), countUnread(user)]);
  const link = (view: boolean, to = 1) => `/inbox?${new URLSearchParams({ ...(view && { view: "all" }), ...(to > 1 && { page: String(to) }) })}`;

  return (
    <div className="flex flex-1 flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-3">
        <InboxIcon className="h-4 w-4 text-muted-foreground" />
        <h1 className="text-sm font-semibold text-foreground">Inbox</h1>
        <nav className="ml-2 flex rounded-md border border-border p-0.5 text-xs">
          {[false, true].map((view) => (
            <Link
              key={String(view)}
              href={link(view)}
              aria-current={view === all ? "page" : undefined}
              className={cn("rounded px-2 py-1", view === all ? "bg-primary-soft-bg text-primary-soft-text" : "text-muted-foreground hover:text-foreground")}
            >
              {view ? "All" : `Unread${unread > 0 ? ` (${unread})` : ""}`}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          {unread > 0 && <MarkAllReadButton />}
          <Link href="/settings/notifications" title="Notification settings" className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground">
            <Settings className="h-4 w-4" />
          </Link>
        </div>
      </header>
      <div className="flex-1 overflow-y-auto">
        {items.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-1 px-4 py-24 text-center text-faint-foreground">
            <InboxIcon className="h-8 w-8" />
            <p className="text-sm">{all ? "Nothing here yet" : "You're all caught up"}</p>
            <p className="text-xs">Assignments, comments and changes to your issues and projects show up here</p>
          </div>
        ) : (
          <ul>
            {items.map((item) => (
              <InboxRow key={item.id} item={item} />
            ))}
          </ul>
        )}
        {(page > 1 || hasMore) && (
          <div className="flex justify-between px-5 py-3 text-xs text-primary">
            {page > 1 ? <Link href={link(all, page - 1)}>Newer</Link> : <span />}
            {hasMore && <Link href={link(all, page + 1)}>Older</Link>}
          </div>
        )}
      </div>
    </div>
  );
}
