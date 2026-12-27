"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { RotateCcw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { purgeIssue, restoreIssue } from "@/actions/trash";
import { Button } from "@/components/ui/button";
import { DataTable, type DataTableColumn } from "@/components/ui/data-table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { callAction } from "@/lib/action-result";
import { TRASH_DAYS } from "@/lib/trash-days";
import { formatDate } from "@/lib/utils";

export interface TrashRow {
  id: string;
  title: string;
  projectName: string;
  deletedBy: string;
  deletedAt: string;
}

function daysLeft(deletedAt: string, now: number) {
  return Math.max(0, Math.ceil(TRASH_DAYS - (now - new Date(deletedAt).getTime()) / 86_400_000));
}

export function TrashTable({ issues }: { issues: TrashRow[] }) {
  const router = useRouter();
  const [search, setSearch] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [purging, setPurging] = React.useState<TrashRow | null>(null);
  const [now] = React.useState(() => Date.now());

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? issues.filter((i) => [i.id, i.title, i.projectName, i.deletedBy].some((text) => text.toLowerCase().includes(q))) : issues;
  }, [issues, search]);

  async function restore(issue: TrashRow) {
    setBusy(true);
    try {
      const { projectId, notes } = await callAction(restoreIssue(issue.id));
      toast.success(`${issue.id} restored`, {
        description: notes.join(" ") || undefined,
        action: { label: "Open", onClick: () => router.push(`/projects/${projectId}?issue=${encodeURIComponent(issue.id)}`) },
      });
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to restore the issue");
    } finally {
      setBusy(false);
    }
  }

  async function purge(issue: TrashRow) {
    setBusy(true);
    try {
      await callAction(purgeIssue(issue.id));
      toast.success(`${issue.id} deleted for good`);
      setPurging(null);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete the issue");
    } finally {
      setBusy(false);
    }
  }

  const columns: DataTableColumn<TrashRow>[] = [
    { key: "id", header: "ID", sortValue: (i) => i.id, className: "whitespace-nowrap text-muted-foreground", render: (i) => i.id },
    { key: "title", header: "Title", sortValue: (i) => i.title.toLowerCase(), className: "text-foreground", render: (i) => i.title },
    { key: "project", header: "Project", sortValue: (i) => i.projectName.toLowerCase(), className: "text-muted-foreground", render: (i) => i.projectName },
    {
      key: "deleted",
      header: "Deleted",
      sortValue: (i) => i.deletedAt,
      className: "whitespace-nowrap text-muted-foreground",
      render: (i) => `${formatDate(i.deletedAt)} by ${i.deletedBy}`,
    },
    {
      key: "left",
      header: "Time left",
      className: "whitespace-nowrap text-muted-foreground",
      render: (i) => {
        const days = daysLeft(i.deletedAt, now);
        return <span suppressHydrationWarning>{days === 0 ? "Any moment" : `${days} day${days === 1 ? "" : "s"}`}</span>;
      },
    },
    {
      key: "actions",
      header: "",
      className: "text-right",
      render: (i) => (
        <div className="flex justify-end gap-1.5">
          <Button variant="outline" size="sm" className="h-7 gap-1 text-xs" disabled={busy} aria-label={`Restore ${i.id}`} onClick={() => restore(i)}>
            <RotateCcw className="h-3.5 w-3.5" /> Restore
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 gap-1 text-xs text-muted-foreground hover:text-red-600"
            disabled={busy}
            aria-label={`Delete ${i.id} for good`}
            onClick={() => setPurging(i)}
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete for good
          </Button>
        </div>
      ),
    },
  ];

  return (
    <>
      <DataTable
        columns={columns}
        rows={filtered}
        getRowKey={(i) => i.id}
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Search deleted issues..."
        emptyMessage={issues.length === 0 ? "The trash is empty." : "No deleted issues match your search."}
      />
      <Dialog open={!!purging} onOpenChange={(open) => !open && !busy && setPurging(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {purging?.id} for good?</DialogTitle>
            <DialogDescription>
              “{purging?.title}”, its discussion, history and files can&apos;t be restored after this.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={busy} onClick={() => setPurging(null)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={busy} onClick={() => purging && purge(purging)}>
              Delete for good
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
