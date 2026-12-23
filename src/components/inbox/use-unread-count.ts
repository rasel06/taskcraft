"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

const CHANGED = "taskcraft:inbox-changed";
const REFRESH_EVERY_MS = 60_000;

// Call after marking something as read, so the sidebar follows right away.
export function inboxChanged() {
  window.dispatchEvent(new Event(CHANGED));
}

export function useUnreadCount(fromServer: number) {
  const pathname = usePathname();
  const [count, setCount] = React.useState(fromServer);
  const [lastFromServer, setLastFromServer] = React.useState(fromServer);

  if (fromServer !== lastFromServer) {
    setLastFromServer(fromServer);
    setCount(fromServer);
  }

  React.useEffect(() => {
    let latest = 0;
    async function refresh() {
      if (document.hidden) return;
      const request = ++latest;
      try {
        const response = await fetch("/api/inbox/unread");
        if (!response.ok) return;
        const { count } = await response.json();
        if (request === latest) setCount(count);
      } catch {
        // Offline: keep the last number and try again later.
      }
    }
    refresh();
    const timer = setInterval(refresh, REFRESH_EVERY_MS);
    window.addEventListener(CHANGED, refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      latest = -1;
      clearInterval(timer);
      window.removeEventListener(CHANGED, refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [pathname]);

  return count;
}
