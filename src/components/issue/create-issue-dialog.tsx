"use client";

import * as React from "react";
import { toast } from "sonner";
import { Plus, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { FormError } from "@/components/ui/form";
import { PriorityIcon } from "@/components/shared/priority-icon";
import { StatusIcon } from "@/components/shared/status-icon";
import { UserAvatar } from "@/components/shared/user-avatar";
import { createIssue } from "@/actions/issues";
import { callAction } from "@/lib/action-result";
import { AttachmentGrid, AttachmentPickerButton, uploadStagedFiles, useStagedFiles } from "@/components/issue/issue-attachments";
import { DueDatePicker } from "@/components/issue/due-date";
import { MilestoneSelect } from "@/components/issue/milestone-select";
import { LabelChips, LabelPicker, useIssueOptions } from "@/components/issue/labels";
import { parseLabels } from "@/lib/labels";
import { PRIORITIES } from "@/lib/constants";
import { useProjectIssueStatuses, defaultIssueStatusName } from "@/components/shared/issue-statuses-context";
import type { ProjectLite, UserLite } from "@/lib/types";

export function CreateIssueDialog({
  projects,
  users,
  defaultProjectId,
  trigger,
}: {
  projects: (ProjectLite & { teamIdentifier: string })[];
  users: UserLite[];
  defaultProjectId?: string;
  trigger: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const [createMore, setCreateMore] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const [title, setTitle] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [status, setStatus] = React.useState<string>("");
  const [priority, setPriority] = React.useState<string>(PRIORITIES[0]);
  const [assigneeIds, setAssigneeIds] = React.useState<string[]>([]);
  const [projectId, setProjectId] = React.useState<string>(defaultProjectId ?? "");
  const { statuses } = useProjectIssueStatuses(projectId);
  // Only the project's team can open its issues, so only they can be assigned.
  const project = projects.find((p) => p.id === projectId);
  const teamId = project?.teamId;
  const assignable = teamId ? users.filter((u) => u.teamIds?.includes(teamId)) : [];
  // Fall back to the project's default whenever the chosen status isn't in its
  // workflow (nothing picked yet, or the project was switched).
  const effectiveStatus = statuses.some((s) => s.name === status) ? status : defaultIssueStatusName(statuses);
  const [dueDate, setDueDate] = React.useState<string | null>(null);
  const [pickedMilestoneId, setMilestoneId] = React.useState<string | null>(null);
  // Another project has other milestones.
  const milestoneId = project?.milestones.some((m) => m.id === pickedMilestoneId) ? pickedMilestoneId : null;
  const { templates } = useIssueOptions();
  const [templateId, setTemplateId] = React.useState("");
  const [labels, setLabels] = React.useState<string[]>([]);
  const { staged: stagedFiles, add: addFiles, remove: removeFile, clear: clearFiles } = useStagedFiles();
  const [uploading, setUploading] = React.useState(false);
  const titleRef = React.useRef<HTMLInputElement>(null);

  function resetFields() {
    setTitle("");
    setDescription("");
    setTemplateId("");
    clearFiles();
    setError(null);
  }

  function resetAll() {
    resetFields();
    setStatus("");
    setPriority(PRIORITIES[0]);
    setAssigneeIds([]);
    setDueDate(null);
    setMilestoneId(null);
    setLabels([]);
    setProjectId(defaultProjectId ?? "");
  }

  // Fills in the template without touching what was typed. Switching templates
  // replaces what the previous one filled in.
  function applyTemplate(id: string) {
    const next = templates.find((t) => t.id === id);
    if (!next) return;
    const last = templates.find((t) => t.id === templateId);
    setTemplateId(id);
    if (!title.trim() || title === last?.title) setTitle(next.title);
    if (!description.trim() || description === last?.description) setDescription(next.description);
    if (priority === PRIORITIES[0] || priority === last?.priority) setPriority(next.priority);
    if (labels.length === 0 || labels.join(",") === last?.labels) setLabels(parseLabels(next.labels));
    titleRef.current?.focus();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (pending) return;
    if (!projectId) {
      setError("Pick a project first");
      return;
    }
    if (!title.trim()) {
      setError("Issue title is required");
      return;
    }
    setError(null);
    setPending(true);
    try {
      // Files are only uploaded now, when the user presses "Create issue".
      let attachments: Awaited<ReturnType<typeof uploadStagedFiles>> = [];
      if (stagedFiles.length > 0) {
        setUploading(true);
        attachments = await uploadStagedFiles(projectId, stagedFiles);
        setUploading(false);
      }
      const issue = await callAction(createIssue({
        title,
        description,
        status: effectiveStatus,
        priority,
        assigneeIds,
        projectId,
        labels,
        attachments,
        dueDate,
        milestoneId,
      }));
      toast.success(`Issue ${issue.id} created`);
      if (createMore) {
        resetFields();
        titleRef.current?.focus();
      } else {
        setOpen(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create issue");
    } finally {
      setUploading(false);
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // Reset when opening, not closing: clearing the form while the close
        // animation plays makes the fading dialog flicker as its content jumps.
        if (next) resetAll();
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent size="lg" className="flex max-h-[85vh] flex-col overflow-hidden">
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <DialogHeader className="shrink-0">
            <DialogTitle>New issue</DialogTitle>
          </DialogHeader>

          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
            <FormError message={error} />
            <section className="flex flex-col gap-3">
              <div className="flex flex-wrap gap-2">
              <Select
                value={projectId}
                onValueChange={(v) => {
                  setProjectId(v);
                  const nextTeamId = projects.find((p) => p.id === v)?.teamId;
                  setAssigneeIds((prev) => prev.filter((id) => users.some((u) => u.id === id && u.teamIds?.includes(nextTeamId ?? ""))));
                  titleRef.current?.focus();
                }}
              >
                <SelectTrigger autoFocus={!defaultProjectId} className="h-8 w-auto min-w-40 gap-1.5 rounded-md border border-border bg-muted/30 text-xs">
                  <SelectValue placeholder="Choose a project..." />
                </SelectTrigger>
                <SelectContent>
                  {projects.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.teamIdentifier} · {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {templates.length > 0 && (
                <Select value={templateId} onValueChange={applyTemplate}>
                  <SelectTrigger aria-label="Template" className="h-8 w-auto gap-1.5 rounded-md border border-border bg-muted/30 text-xs">
                    <SelectValue placeholder="Use a template" />
                  </SelectTrigger>
                  <SelectContent>
                    {templates.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              </div>

              <Input
                ref={titleRef}
                autoFocus={!!defaultProjectId}
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (error) setError(null);
                }}
                placeholder="Issue title"
                className="h-10 rounded-none border-0 border-b border-border bg-transparent px-0 text-base font-medium focus-visible:border-primary focus-visible:ring-0"
                required
              />
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Add a description..."
                className="min-h-20 rounded-md border border-border bg-muted/10 px-3 py-2 text-sm focus-visible:ring-1 focus-visible:ring-ring"
              />
            </section>

            <section className="flex flex-col gap-2 border-t border-border pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Properties</h3>
              <div className="flex flex-wrap items-center gap-2">
                <Select value={effectiveStatus} onValueChange={setStatus} disabled={!projectId}>
                  <SelectTrigger className="h-8 w-auto gap-1.5 rounded-md border border-border bg-muted/30 text-xs">
                    <StatusIcon status={effectiveStatus} projectId={projectId} />
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {statuses.map((s) => (
                      <SelectItem key={s.id} value={s.name} icon={<StatusIcon status={s.name} projectId={projectId} />}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select value={priority} onValueChange={setPriority}>
                  <SelectTrigger className="h-8 w-auto gap-1.5 rounded-md border border-border bg-muted/30 text-xs">
                    <PriorityIcon priority={priority} />
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PRIORITIES.map((p) => (
                      <SelectItem key={p} value={p} icon={<PriorityIcon priority={p} />}>
                        {p}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>

                <Select
                  value=""
                  disabled={!projectId}
                  onValueChange={(id) => setAssigneeIds((prev) => (prev.includes(id) ? prev : [...prev, id]))}
                >
                  <SelectTrigger className="h-8 w-auto gap-1.5 rounded-md border border-border bg-muted/30 text-xs">
                    <SelectValue placeholder={assigneeIds.length ? `${assigneeIds.length} assignee${assigneeIds.length === 1 ? "" : "s"}` : "Assignees"} />
                  </SelectTrigger>
                  <SelectContent>
                    {assignable
                      .filter((u) => !assigneeIds.includes(u.id))
                      .map((u) => (
                        <SelectItem key={u.id} value={u.id} icon={<UserAvatar user={u} className="h-4 w-4" />}>
                          {u.name}
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>

                <DueDatePicker value={dueDate} onChange={setDueDate} className="border-border bg-muted/30" />

                {!!project && project.milestones.length > 0 && (
                  <MilestoneSelect
                    milestones={project.milestones}
                    value={milestoneId}
                    onChange={setMilestoneId}
                    className="h-8 w-auto max-w-56 gap-1.5 rounded-md border border-border bg-muted/30 text-xs"
                  />
                )}
              </div>
              {assigneeIds.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {assigneeIds.map((id) => {
                    const u = users.find((x) => x.id === id);
                    if (!u) return null;
                    return (
                      <Badge key={id} variant="outline">
                        <UserAvatar user={u} className="h-3.5 w-3.5" /> {u.name}
                        <button
                          type="button"
                          onClick={() => setAssigneeIds(assigneeIds.filter((x) => x !== id))}
                          className="ml-0.5 hover:text-white"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </Badge>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="flex flex-col gap-2 border-t border-border pt-4">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Labels</h3>
              <div className="flex flex-wrap items-center gap-1.5">
                <LabelChips labels={labels.join(",")} />
                <LabelPicker value={labels} onChange={setLabels} />
              </div>
            </section>

            {stagedFiles.length > 0 && (
              <section className="flex flex-col gap-2 border-t border-border pt-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Attachments <span className="font-normal normal-case text-faint-foreground">({stagedFiles.length})</span>
                </h3>
                <AttachmentGrid staged={stagedFiles} onRemoveStaged={removeFile} disabled={pending} />
                <p className="text-[11px] text-faint-foreground">Files are uploaded when you press Create issue.</p>
              </section>
            )}
          </div>

          <DialogFooter className="shrink-0">
            <div className="flex items-center gap-3">
              <AttachmentPickerButton onPick={addFiles} disabled={pending} label={stagedFiles.length ? String(stagedFiles.length) : undefined} />
              <div className="flex items-center gap-2">
                <Switch checked={createMore} onCheckedChange={setCreateMore} id="create-more" />
                <Label htmlFor="create-more" className="cursor-pointer">
                  Create more
                </Label>
              </div>
            </div>
            <Button type="submit" variant="primary" disabled={pending}>
              <Plus className="h-4 w-4" />
              {uploading ? "Uploading..." : pending ? "Creating..." : "Create issue"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
