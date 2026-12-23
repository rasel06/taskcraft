"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { LockOpen } from "lucide-react";
import { unlockMember } from "@/actions/members";
import { callAction } from "@/lib/action-result";

export function UnlockMemberButton({ userId, name }: { userId: string; name: string }) {
  const router = useRouter();
  const [pending, setPending] = React.useState(false);

  async function unlock() {
    setPending(true);
    try {
      await callAction(unlockMember(userId));
      toast.success(`${name} can sign in again`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to unlock the account");
    } finally {
      setPending(false);
    }
  }

  return (
    <button
      type="button"
      onClick={unlock}
      disabled={pending}
      title="Unlock account"
      aria-label={`Unlock ${name}`}
      className="text-amber-600 hover:text-amber-700 disabled:opacity-50 dark:text-amber-400 dark:hover:text-amber-300"
    >
      <LockOpen className="h-3.5 w-3.5" />
    </button>
  );
}
