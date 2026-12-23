"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { deleteRole } from "@/actions/roles";
import { callAction } from "@/lib/action-result";

export function DeleteRoleDialog({ roleId, name, memberCount }: { roleId: string; name: string; memberCount: number }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [pending, setPending] = React.useState(false);

  async function handleDelete() {
    setPending(true);
    try {
      await callAction(deleteRole(roleId));
      toast.success(`${name} deleted`);
      setOpen(false);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete role");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="ghost" size="sm" title="Delete role" aria-label={`Delete ${name}`} className="hover:text-red-500">
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{memberCount > 0 ? `${name} is still in use` : `Delete ${name}?`}</DialogTitle>
          <DialogDescription>
            {memberCount > 0
              ? `${memberCount === 1 ? "1 person has" : `${memberCount} people have`} this role. Give them another role on the Members page, then delete it.`
              : "Nobody has this role. This can't be undone."}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="justify-end">
          {memberCount > 0 ? (
            <Button variant="outline" onClick={() => setOpen(false)}>
              Close
            </Button>
          ) : (
            <Button variant="destructive" onClick={handleDelete} disabled={pending}>
              {pending ? "Deleting..." : "Delete role"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
