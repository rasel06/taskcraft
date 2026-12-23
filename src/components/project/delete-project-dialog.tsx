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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { deleteProject } from "@/actions/projects";
import { callAction } from "@/lib/action-result";

// Irreversible: deleting a project cascades its issues, milestones, members
// and workflow. The user must type the project name to confirm.
export function DeleteProjectDialog({
  projectId,
  projectName,
  issueCount,
  trigger,
}: {
  projectId: string;
  projectName: string;
  issueCount: number;
  // Custom trigger (e.g. a compact icon button in a list row). Falls back to
  // the full "Delete project" button when omitted.
  trigger?: React.ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [confirmText, setConfirmText] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const confirmed = confirmText.trim() === projectName;

  async function handleDelete() {
    if (!confirmed || pending) return;
    setPending(true);
    try {
      const result = await callAction(deleteProject(projectId));
      toast.success(`Project "${result.name}" deleted`);
      // Leave the (now gone) settings page.
      router.push("/projects");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete project");
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setConfirmText("");
      }}
    >
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="destructive" size="sm" className="w-fit">
            <Trash2 className="h-3.5 w-3.5" /> Delete project
          </Button>
        )}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Delete &ldquo;{projectName}&rdquo;?</DialogTitle>
          <DialogDescription>
            This permanently deletes the project
            {issueCount > 0
              ? ` along with its ${issueCount} issue${issueCount === 1 ? "" : "s"}`
              : ""}
            , plus its milestones, members and workflow. This can&apos;t be undone.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1.5 px-5 py-4">
          <Label htmlFor="confirm-project-name">
            Type <span className="font-semibold text-foreground">{projectName}</span> to confirm
          </Label>
          <Input
            id="confirm-project-name"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder={projectName}
            autoComplete="off"
            autoFocus
          />
        </div>
        <DialogFooter className="justify-end">
          <Button variant="outline" onClick={() => setOpen(false)} disabled={pending}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={handleDelete} disabled={!confirmed || pending}>
            {pending ? "Deleting..." : "Delete project"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
