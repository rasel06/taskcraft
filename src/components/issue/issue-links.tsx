"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Lock, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { createIssue, updateIssue } from "@/actions/issues";
import { AssigneeAvatars } from "@/components/shared/assignee-avatars";
import { StatusIcon } from "@/components/shared/status-icon";
import { Button } from "@/components/ui/button";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { callAction } from "@/lib/action-result";
import { PRIORITIES } from "@/lib/constants";
import type { IssueLink, IssueLinks } from "@/lib/issue-view";
import { cn } from "@/lib/utils";

const problem = (err: unknown, fallback: string) => toast.error(err instanceof Error ? err.message : fallback);

function LinkLabel({ link, onOpen }: { link: IssueLink; onOpen: (link: IssueLink) => void }) {
  if (link.title === null) {
    return (
      <span title="You can't open this issue" className="flex min-w-0 flex-1 items-center gap-1.5 px-1 text-muted-foreground">
        <Lock className="h-3.5 w-3.5 shrink-0" /> {link.id}
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={() => onOpen(link)}
      title={`${link.id} ${link.title}`}
      className="flex min-w-0 flex-1 items-center gap-1.5 rounded px-1 py-0.5 text-left hover:bg-muted"
    >
      <StatusIcon status={link.status ?? ""} projectId={link.projectId} />
      <span className="shrink-0 text-muted-foreground">{link.id}</span>
      <span className={cn("truncate text-foreground", link.closed && "text-muted-foreground line-through")}>{link.title}</span>
    </button>
  );
}

// The subtasks of an issue, with their progress and a field to add more.
export function SubtasksSection({
  issueId,
  projectId,
  subtasks,
  canAdd,
  onOpen,
}: {
  issueId: string;
  projectId: string;
  subtasks: IssueLink[];
  canAdd: boolean;
  onOpen: (link: IssueLink) => void;
}) {
  const router = useRouter();
  const [title, setTitle] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const done = subtasks.filter((s) => s.closed).length;

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || pending) return;
    setPending(true);
    try {
      await callAction(createIssue({ title, projectId, parentId: issueId, status: "", priority: PRIORITIES[0] }));
      setTitle("");
      router.refresh();
    } catch (err) {
      problem(err, "Failed to add the subtask");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        Subtasks{" "}
        {subtasks.length > 0 && (
          <span className="font-normal normal-case text-faint-foreground">
            ({done} of {subtasks.length} done)
          </span>
        )}
      </h2>
      {subtasks.length > 0 && (
        <>
          <div className="h-1 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-emerald-500" style={{ width: `${(done / subtasks.length) * 100}%` }} />
          </div>
          <ul className="flex flex-col gap-0.5 text-sm">
            {subtasks.map((link) => (
              <li key={link.id} className="flex items-center gap-2">
                <LinkLabel link={link} onOpen={onOpen} />
                <AssigneeAvatars users={link.assignees} className="h-5 w-5 shrink-0" />
              </li>
            ))}
          </ul>
        </>
      )}
      {canAdd && (
        <form onSubmit={add} className="flex gap-2">
          {/* Not disabled while saving, so it keeps the focus for the next one. */}
          <Input
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            readOnly={pending}
            aria-label="New subtask"
            placeholder="Add a subtask and press Enter"
            className="h-8 text-sm"
          />
          <Button type="submit" variant="outline" size="sm" className="h-8" disabled={!title.trim() || pending}>
            {pending ? "Adding..." : "Add"}
          </Button>
        </form>
      )}
    </section>
  );
}

// "Parent", "Blocked by" and "Blocks" in the properties panel.
export function IssueLinkProperties({
  issueId,
  projectId,
  links,
  canEdit,
  onOpen,
  property: Property,
}: {
  issueId: string;
  projectId: string;
  links: IssueLinks;
  canEdit: boolean;
  onOpen: (link: IssueLink) => void;
  property: React.ComponentType<{ label: string; children: React.ReactNode }>;
}) {
  const router = useRouter();
  const [busy, setBusy] = React.useState(false);

  async function save(input: Parameters<typeof updateIssue>[1]) {
    setBusy(true);
    try {
      await callAction(updateIssue(issueId, input));
      router.refresh();
    } catch (err) {
      problem(err, "Failed to update the issue");
    } finally {
      setBusy(false);
    }
  }

  const row = (link: IssueLink, removeLabel?: string, remove?: () => void) => (
    <div key={link.id} className="flex items-center gap-1 text-xs">
      <LinkLabel link={link} onOpen={onOpen} />
      {remove && canEdit && (
        <button
          type="button"
          onClick={remove}
          disabled={busy}
          title={removeLabel}
          aria-label={removeLabel}
          className="shrink-0 rounded p-0.5 text-faint-foreground hover:bg-muted hover:text-foreground"
        >
          <X className="h-3 w-3" />
        </button>
      )}
    </div>
  );
  const none = <span className="text-xs text-faint-foreground">None</span>;

  return (
    <>
      {/* An issue with subtasks can't be one itself. */}
      {links.subtasks.length === 0 && (
        <Property label="Parent">
          {links.parent ? (
            row(links.parent, `Remove from ${links.parent.id}`, () => save({ parentId: null }))
          ) : canEdit ? (
            <IssuePicker
              label="Set parent"
              projectId={projectId}
              sameProject
              disabled={busy}
              accepts={(i) => i.id !== issueId && !i.parentId}
              onPick={(parentId) => save({ parentId })}
            />
          ) : (
            none
          )}
        </Property>
      )}
      <Property label="Blocked by">
        <div className="flex flex-col gap-1">
          {links.blockedBy.map((link) => row(link, `No longer blocked by ${link.id}`, () => save({ removeBlockerId: link.id })))}
          {canEdit ? (
            <IssuePicker
              label="Add issue"
              projectId={projectId}
              disabled={busy}
              accepts={(i) => i.id !== issueId && !links.blockedBy.some((b) => b.id === i.id)}
              onPick={(addBlockerId) => save({ addBlockerId })}
            />
          ) : (
            links.blockedBy.length === 0 && none
          )}
        </div>
      </Property>
      {links.blocking.length > 0 && (
        <Property label="Blocks">
          <div className="flex flex-col gap-1">{links.blocking.map((link) => row(link))}</div>
        </Property>
      )}
    </>
  );
}

interface FoundIssue {
  id: string;
  title: string;
  status: string;
  projectId: string;
  parentId: string | null;
}

// Finds an issue by its ID or text. Starts with the latest of this project.
function IssuePicker({
  label,
  projectId,
  sameProject = false,
  disabled,
  accepts,
  onPick,
}: {
  label: string;
  projectId: string;
  sameProject?: boolean;
  disabled?: boolean;
  accepts: (issue: FoundIssue) => boolean;
  onPick: (id: string) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const [found, setFound] = React.useState<FoundIssue[] | null>(null);

  React.useEffect(() => {
    if (!open) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      const params = new URLSearchParams();
      if (search.trim()) params.set("q", search.trim());
      if (sameProject || !search.trim()) params.set("project", projectId);
      try {
        const res = await fetch(`/api/search?${params}`, { signal: abort.signal });
        if (!res.ok) throw new Error(`Search failed: ${res.status}`);
        setFound((await res.json()).issues ?? []);
      } catch (err) {
        if (abort.signal.aborted) return;
        console.error(err);
        setFound([]);
      }
    }, 150);
    return () => {
      abort.abort();
      clearTimeout(timer);
    };
  }, [open, search, projectId, sameProject]);

  const shown = found?.filter(accepts);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setSearch("");
          setFound(null);
        }
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          className="inline-flex h-6 w-fit items-center gap-1 rounded-full border border-dashed border-input px-2 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <Plus className="h-3 w-3" /> {label}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-0" align="end">
        {/* The server already picked the matches. */}
        <Command shouldFilter={false}>
          <CommandInput value={search} onValueChange={setSearch} placeholder="Find an issue by ID or title" />
          <CommandList className="max-h-56 p-1">
            {shown?.length === 0 && <p className="px-2 py-3 text-center text-xs text-muted-foreground">No matching issues</p>}
            <CommandGroup>
              {shown?.map((issue) => (
                <CommandItem
                  key={issue.id}
                  value={issue.id}
                  className="gap-2 py-1.5 text-xs"
                  onSelect={() => {
                    setOpen(false);
                    onPick(issue.id);
                  }}
                >
                  <StatusIcon status={issue.status} projectId={issue.projectId} />
                  <span className="shrink-0 text-muted-foreground">{issue.id}</span>
                  <span className="truncate">{issue.title}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
