"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { format } from "date-fns";
import { Pencil, Trash2, Plus, CalendarIcon, X } from "lucide-react";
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
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { PriorityIcon } from "@/components/shared/priority-icon";
import { UserAvatar } from "@/components/shared/user-avatar";
import { createProject, updateProject, addProjectMember, removeProjectMember } from "@/actions/projects";
import { addMilestone, deleteMilestone, updateMilestone } from "@/actions/milestones";
import { addIssueStatusPresetToProject, setIssueStatusProgress } from "@/actions/issue-status-presets";
import { deleteStatus, reorderStatuses, setDefaultStatus } from "@/actions/statuses";
import { callAction } from "@/lib/action-result";
import { PRIORITIES, DATE_GRANULARITIES, type DateGranularity } from "@/lib/constants";
import { cn } from "@/lib/utils";
import type { TeamWithProjects, UserLite, ProjectOverview, ProjectSetup } from "@/lib/types";
import type { IssueStatusPresetDef } from "@/lib/project-status";
import {
  IssueWorkflowPicker,
  initialWorkflowSelection,
  presetProgress,
  type WorkflowSelection,
} from "@/components/settings/issue-workflow";

interface DraftMilestone {
  key: string;
  // Set once it is saved.
  id?: string;
  name: string;
  description: string;
  // How many issues are in it.
  issues?: number;
}

function formatByGranularity(date: Date, granularity: DateGranularity) {
  switch (granularity) {
    case "Month":
      return format(date, "MMM yyyy");
    case "Quarter":
      return `Q${Math.floor(date.getMonth() / 3) + 1} ${date.getFullYear()}`;
    case "Half-year":
      return `H${date.getMonth() < 6 ? 1 : 2} ${date.getFullYear()}`;
    case "Year":
      return `${date.getFullYear()}`;
    default:
      return format(date, "MMM d, yyyy");
  }
}

// The preset behind each of a project's statuses. One that isn't linked to a
// preset is matched by name, or left out and never touched here.
function withPresets(setup: ProjectSetup, presets: IssueStatusPresetDef[]) {
  return setup.workflow.flatMap((s) => {
    const preset = presets.find((p) => p.id === s.presetId) ?? presets.find((p) => p.name.toLowerCase() === s.name.toLowerCase());
    return preset ? [{ ...s, presetId: preset.id }] : [];
  });
}

function savedWorkflow(setup: ProjectSetup, presets: IssueStatusPresetDef[]): WorkflowSelection {
  const statuses = withPresets(setup, presets);
  return {
    presetIds: statuses.map((s) => s.presetId),
    defaultPresetId: statuses.find((s) => s.isDefault)?.presetId ?? null,
    progress: { ...presetProgress(presets), ...Object.fromEntries(statuses.map((s) => [s.presetId, s.progress])) },
  };
}

const savedMilestones = (setup: ProjectSetup): DraftMilestone[] =>
  setup.milestones.map((m) => ({ key: m.id, id: m.id, name: m.name, description: m.description ?? "", issues: m.issues }));

const NEW_PROJECT_CAN: ProjectSetup["can"] = { changeWorkflow: true, removeStatus: true, createMilestone: true, editMilestone: true, removeMilestone: true };

function DatePickerField({
  label,
  date,
  onChange,
  granularity,
}: {
  label: string;
  date: Date | undefined;
  onChange: (d: Date | undefined) => void;
  granularity: DateGranularity;
}) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" className="w-full justify-start font-normal">
            <CalendarIcon className="h-4 w-4 text-muted-foreground" />
            {date ? formatByGranularity(date, granularity) : <span className="text-muted-foreground">Set date</span>}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0">
          <Calendar mode="single" selected={date} onSelect={onChange} />
        </PopoverContent>
      </Popover>
    </div>
  );
}

export function CreateProjectDrawer({
  teams,
  users,
  issueStatusPresets,
  defaultTeamId,
  project,
  setup,
  currentUserId,
  trigger,
}: {
  teams: TeamWithProjects[];
  users: UserLite[];
  // Library the project's issue workflow is chosen from.
  issueStatusPresets: IssueStatusPresetDef[];
  defaultTeamId?: string;
  // When both are set, the dialog edits this project instead of creating one.
  // It has the same fields either way.
  project?: ProjectOverview;
  setup?: ProjectSetup;
  currentUserId: string;
  trigger: React.ReactNode;
}) {
  const router = useRouter();
  const isEdit = !!project;
  const can = setup?.can ?? NEW_PROJECT_CAN;
  const [open, setOpen] = React.useState(false);
  const [pending, setPending] = React.useState<"draft" | "publish" | null>(null);

  const [name, setName] = React.useState(project?.name ?? "");
  const [description, setDescription] = React.useState(project?.description ?? "");
  const [teamId, setTeamId] = React.useState(project?.team.id ?? defaultTeamId ?? teams[0]?.id ?? "");
  const [leadId, setLeadId] = React.useState(project?.lead.id ?? "");
  const [memberIds, setMemberIds] = React.useState<string[]>(
    project ? project.memberIds.filter((id) => id !== project.lead.id) : [],
  );
  const [priority, setPriority] = React.useState<string>(project?.priority ?? PRIORITIES[0]);
  const [granularity, setGranularity] = React.useState<DateGranularity>("Month");
  const [startDate, setStartDate] = React.useState<Date | undefined>(project?.startDate ? new Date(project.startDate) : undefined);
  const [targetDate, setTargetDate] = React.useState<Date | undefined>(project?.targetDate ? new Date(project.targetDate) : undefined);
  const [milestones, setMilestones] = React.useState<DraftMilestone[]>(() => (setup ? savedMilestones(setup) : []));
  const [workflow, setWorkflow] = React.useState<WorkflowSelection>(() =>
    setup ? savedWorkflow(setup, issueStatusPresets) : initialWorkflowSelection(issueStatusPresets),
  );
  const [msName, setMsName] = React.useState("");
  const [msDesc, setMsDesc] = React.useState("");
  const [editingKey, setEditingKey] = React.useState<string | null>(null);
  const [createMore, setCreateMore] = React.useState(false);
  const nameRef = React.useRef<HTMLInputElement>(null);

  // The lead and members come from the project's team. When editing, people
  // already on the project stay listed. The creator can lead, but isn't a member.
  const creatorId = project ? project.creatorId : currentUserId;
  const eligibleIds = new Set([...(teams.find((t) => t.id === teamId)?.memberIds ?? []), ...(project ? [project.lead.id, ...project.memberIds] : [])]);
  const eligibleUsers = users.filter((u) => eligibleIds.has(u.id));

  function changeTeam(id: string) {
    const nextIds = teams.find((t) => t.id === id)?.memberIds ?? [];
    setTeamId(id);
    if (!nextIds.includes(leadId)) setLeadId("");
    setMemberIds(memberIds.filter((m) => nextIds.includes(m)));
  }

  function resetFields() {
    setName("");
    setDescription("");
    setMilestones([]);
    setMsName("");
    setMsDesc("");
    setEditingKey(null);
  }

  function reset() {
    if (isEdit && project) {
      setName(project.name);
      setDescription(project.description ?? "");
      setLeadId(project.lead.id);
      setMemberIds(project.memberIds.filter((id) => id !== project.lead.id));
      setPriority(project.priority);
      setStartDate(project.startDate ? new Date(project.startDate) : undefined);
      setTargetDate(project.targetDate ? new Date(project.targetDate) : undefined);
      if (setup) {
        setWorkflow(savedWorkflow(setup, issueStatusPresets));
        setMilestones(savedMilestones(setup));
      }
      cancelMilestoneEdit();
      return;
    }
    resetFields();
    setLeadId("");
    setMemberIds([]);
    setPriority(PRIORITIES[0]);
    setStartDate(undefined);
    setTargetDate(undefined);
    setWorkflow(initialWorkflowSelection(issueStatusPresets));
  }

  // Adding comes first and removing last, so there is always a default status.
  async function saveWorkflow(projectId: string, before: ProjectSetup) {
    const statuses = withPresets(before, issueStatusPresets);
    const statusIds = new Map(statuses.map((s) => [s.presetId, s.id]));
    const progress = new Map(statuses.map((s) => [s.presetId, s.progress]));
    const order = before.workflow.map((s) => s.id);
    for (const id of workflow.presetIds) {
      if (statusIds.has(id)) continue;
      const status = await callAction(addIssueStatusPresetToProject(projectId, id));
      statusIds.set(id, status.id);
      progress.set(id, status.progress);
      order.push(status.id);
    }
    for (const id of workflow.presetIds) {
      const next = workflow.progress[id] ?? null;
      const started = issueStatusPresets.find((p) => p.id === id)?.category === "started";
      if (started && next !== progress.get(id)) await callAction(setIssueStatusProgress(projectId, statusIds.get(id)!, next));
    }
    const nextDefault = workflow.defaultPresetId;
    if (nextDefault && nextDefault !== statuses.find((s) => s.isDefault)?.presetId) {
      await callAction(setDefaultStatus("issue", statusIds.get(nextDefault)!, projectId));
    }
    for (const s of statuses) {
      if (workflow.presetIds.includes(s.presetId)) continue;
      await callAction(deleteStatus("issue", s.id, null, projectId));
      order.splice(order.indexOf(s.id), 1);
    }
    // Statuses without a preset aren't in the dialog; they go last if the order changes.
    const chosen = workflow.presetIds.map((id) => statusIds.get(id)!);
    const listed = order.filter((id) => chosen.includes(id));
    if (listed.join() !== chosen.join()) {
      await callAction(reorderStatuses("issue", [...chosen, ...order.filter((id) => !chosen.includes(id))], projectId));
    }
  }

  // One at a time, because milestones are listed in the order they were made.
  async function saveMilestones(projectId: string, before: ProjectSetup) {
    for (const old of before.milestones) {
      if (!milestones.some((m) => m.id === old.id)) await callAction(deleteMilestone(old.id));
    }
    for (const m of milestones) {
      const input = { name: m.name, description: m.description };
      if (!m.id) {
        const { id } = await callAction(addMilestone(projectId, input));
        // So that saving again after a problem doesn't add it twice.
        setMilestones((list) => list.map((x) => (x.key === m.key ? { ...x, id } : x)));
        continue;
      }
      const old = before.milestones.find((x) => x.id === m.id);
      if (old && (old.name !== m.name || (old.description ?? "") !== m.description)) await callAction(updateMilestone(m.id, input));
    }
  }

  async function saveEdit() {
    if (!project) return;
    if (!name.trim()) {
      toast.error("Project name is required");
      return;
    }
    if (!leadId) {
      toast.error("Pick a project lead");
      return;
    }
    if (setup && workflow.presetIds.length === 0) {
      toast.error("Choose at least one issue status");
      return;
    }
    setPending("publish");
    try {
      await callAction(updateProject(project.id, {
        name,
        description: description || null,
        priority,
        leadId,
        startDate: startDate?.toISOString() ?? null,
        targetDate: targetDate?.toISOString() ?? null,
      }));
      // Reconcile members against the new selection; the lead is one too.
      const desired = new Set([...memberIds, leadId].filter((id) => id !== creatorId));
      const previous = new Set(project.memberIds);
      const toAdd = [...desired].filter((id) => !previous.has(id));
      const toRemove = [...previous].filter((id) => !desired.has(id) && id !== currentUserId);
      await Promise.all(toAdd.map((id) => callAction(addProjectMember(project.id, id))));
      await Promise.all(toRemove.map((id) => callAction(removeProjectMember(project.id, id))));
      if (setup) {
        await saveWorkflow(project.id, setup);
        await saveMilestones(project.id, setup);
      }
      toast.success("Project updated");
      setOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update project");
    } finally {
      setPending(null);
      router.refresh();
    }
  }

  function upsertMilestone() {
    const trimmed = msName.trim();
    if (!trimmed) return;
    if (editingKey) {
      setMilestones(milestones.map((m) => (m.key === editingKey ? { ...m, name: trimmed, description: msDesc.trim() } : m)));
      setEditingKey(null);
    } else {
      setMilestones([...milestones, { key: crypto.randomUUID(), name: trimmed, description: msDesc.trim() }]);
    }
    setMsName("");
    setMsDesc("");
  }

  function editMilestone(m: DraftMilestone) {
    setEditingKey(m.key);
    setMsName(m.name);
    setMsDesc(m.description);
  }

  function cancelMilestoneEdit() {
    setEditingKey(null);
    setMsName("");
    setMsDesc("");
  }

  function handleMilestoneKeyDown(e: React.KeyboardEvent) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    upsertMilestone();
  }

  async function submit(mode: "draft" | "publish") {
    if (!name.trim()) {
      toast.error("Project name is required");
      return;
    }
    if (!teamId) {
      toast.error("Pick a team");
      return;
    }
    if (!leadId) {
      toast.error("Pick a project lead");
      return;
    }
    if (workflow.presetIds.length === 0) {
      toast.error("Choose at least one issue status");
      return;
    }
    setPending(mode);
    try {
      const created = await callAction(createProject({
        name,
        description,
        teamId,
        leadId,
        memberIds,
        startDate: startDate?.toISOString() ?? null,
        targetDate: targetDate?.toISOString() ?? null,
        priority,
        isDraft: mode === "draft",
        milestones: milestones.map((m) => ({ name: m.name, description: m.description })),
        issueStatusPresetIds: workflow.presetIds,
        defaultIssueStatusPresetId: workflow.defaultPresetId,
        issueStatusProgress: Object.fromEntries(workflow.presetIds.map((id) => [id, workflow.progress[id] ?? null])),
      }));
      toast.success(mode === "draft" ? "Saved as draft" : "Project published");
      if (createMore) {
        resetFields();
        nameRef.current?.focus();
      } else {
        setOpen(false);
        reset();
        if (mode !== "draft") router.push(`/projects/${created.id}`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create project");
    } finally {
      setPending(null);
    }
  }

  const locked = Object.fromEntries(
    (setup ? withPresets(setup, issueStatusPresets) : [])
      .filter((s) => s.issues > 0 || !can.removeStatus)
      .map((s) => [
        s.presetId,
        s.issues > 0
          ? { note: `${s.issues} issue${s.issues === 1 ? "" : "s"}`, reason: "Issues are in this status. Remove it in the project's settings, where you can move them first." }
          : { note: "", reason: "Your role doesn't allow removing statuses." },
      ]),
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        // An edit starts from what is saved now, not from when the page opened.
        if (!next || isEdit) reset();
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent size="xl" className="flex max-h-[85vh] flex-col overflow-hidden">
        <DialogHeader className="shrink-0">
          <DialogTitle>{isEdit ? "Edit project" : "New project"}</DialogTitle>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 py-5">
          <section className="flex flex-col gap-3">
            <Select value={teamId} onValueChange={changeTeam} disabled={isEdit}>
              <SelectTrigger className="h-8 w-auto min-w-40 gap-1.5 rounded-md border border-border bg-muted/30 text-xs">
                <SelectValue placeholder="Choose a team..." />
              </SelectTrigger>
              <SelectContent>
                {teams.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    {t.name} ({t.identifier})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Input
              ref={nameRef}
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Project name"
              className="h-10 rounded-none border-0 border-b border-border bg-transparent px-0 text-base font-medium focus-visible:border-primary focus-visible:ring-0"
            />
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Write a short brief..."
              className="min-h-20 rounded-md border border-border bg-muted/10 px-3 py-2 text-sm focus-visible:ring-1 focus-visible:ring-ring"
            />
          </section>

          <section className="flex flex-col gap-2 border-t border-border pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Properties</h3>
            <div className="flex flex-wrap items-center gap-2">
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
                value={leadId}
                onValueChange={(id) => {
                  setLeadId(id);
                  setMemberIds((prev) => prev.filter((x) => x !== id));
                }}
              >
                <SelectTrigger className="h-8 w-auto gap-1.5 rounded-md border border-border bg-muted/30 text-xs">
                  {leadId && <UserAvatar user={users.find((u) => u.id === leadId)} className="h-4 w-4" />}
                  <SelectValue placeholder="Project lead" />
                </SelectTrigger>
                <SelectContent>
                  {eligibleUsers
                    .filter((u) => !memberIds.includes(u.id))
                    .map((u) => (
                      <SelectItem key={u.id} value={u.id} icon={<UserAvatar user={u} className="h-4 w-4" />}>
                        {u.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>

              <Select
                value=""
                onValueChange={(id) => setMemberIds((prev) => (prev.includes(id) ? prev : [...prev, id]))}
              >
                <SelectTrigger className="h-8 w-auto gap-1.5 rounded-md border border-border bg-muted/30 text-xs">
                  <SelectValue placeholder={memberIds.length ? `${memberIds.length} member${memberIds.length === 1 ? "" : "s"}` : "Add members"} />
                </SelectTrigger>
                <SelectContent>
                  {eligibleUsers
                    .filter((u) => u.id !== leadId && u.id !== creatorId)
                    .map((u) => (
                      <SelectItem key={u.id} value={u.id}>
                        <span className="flex items-center gap-2">
                          <UserAvatar user={u} className="h-4 w-4" /> {u.name}
                        </span>
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            {memberIds.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {memberIds.map((id) => {
                  const u = users.find((x) => x.id === id);
                  if (!u) return null;
                  return (
                    <Badge key={id} variant="outline">
                      {u.name}
                      <button type="button" onClick={() => setMemberIds(memberIds.filter((x) => x !== id))} className="ml-0.5 hover:text-white">
                        <X className="h-3 w-3" />
                      </button>
                    </Badge>
                  );
                })}
              </div>
            )}
          </section>

          <section className="flex flex-col gap-2 border-t border-border pt-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Timeline</h3>
              <div className="flex rounded-md border border-input p-0.5">
                {DATE_GRANULARITIES.map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGranularity(g)}
                    className={cn(
                      "rounded px-2 py-0.5 text-xs transition-colors",
                      granularity === g ? "bg-primary-soft-bg text-primary-soft-text" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {g}
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <DatePickerField label="Start date" date={startDate} onChange={setStartDate} granularity={granularity} />
              <DatePickerField label="Target date" date={targetDate} onChange={setTargetDate} granularity={granularity} />
            </div>
          </section>

          <section className="flex flex-col gap-2 border-t border-border pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Issue workflow</h3>
            <p className="text-xs text-muted-foreground">The statuses (board columns) this project&apos;s issues move through, in order.</p>
            <IssueWorkflowPicker
              presets={issueStatusPresets}
              value={workflow}
              onChange={setWorkflow}
              disabled={!!pending || !can.changeWorkflow}
              locked={locked}
              hint={can.changeWorkflow ? undefined : "Your role doesn't allow changing this workflow."}
            />
          </section>

          <section className="flex flex-col gap-2 border-t border-border pt-4">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Milestones</h3>
            {milestones.length > 0 ? (
              <ul className="space-y-1.5">
                {milestones.map((m, i) => (
                  <li
                    key={m.key}
                    className={cn(
                      "flex items-center gap-2.5 rounded-md border px-3 py-2",
                      editingKey === m.key ? "border-primary-soft-border bg-primary-soft-bg" : "border-border bg-muted/40",
                    )}
                  >
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950 dark:text-emerald-400">
                      {i + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium text-foreground">{m.name}</div>
                      {m.description && <div className="truncate text-xs text-muted-foreground">{m.description}</div>}
                    </div>
                    {!!m.issues && (
                      <span className="shrink-0 text-xs text-muted-foreground">
                        {m.issues} issue{m.issues === 1 ? "" : "s"}
                      </span>
                    )}
                    {(!m.id || can.editMilestone) && (
                      <button
                        type="button"
                        title="Edit milestone"
                        onClick={() => editMilestone(m)}
                        className="shrink-0 text-muted-foreground hover:text-foreground"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {(!m.id || can.removeMilestone) && (
                      <button
                        type="button"
                        title={m.issues ? "Delete milestone. Its issues stay, without a milestone." : "Delete milestone"}
                        onClick={() => {
                          setMilestones(milestones.filter((x) => x.key !== m.key));
                          if (editingKey === m.key) cancelMilestoneEdit();
                        }}
                        className="shrink-0 text-muted-foreground hover:text-red-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-md border border-dashed border-border px-3 py-2.5 text-xs text-faint-foreground">
                No milestones yet — add the key checkpoints for this project.
              </p>
            )}
            {(can.createMilestone || editingKey) && (
            <div className="flex flex-col gap-1.5 rounded-md border border-border bg-muted/20 p-2.5">
              <Input
                value={msName}
                onChange={(e) => setMsName(e.target.value)}
                onKeyDown={handleMilestoneKeyDown}
                placeholder="Milestone name"
                className="h-8"
              />
              <Input
                value={msDesc}
                onChange={(e) => setMsDesc(e.target.value)}
                onKeyDown={handleMilestoneKeyDown}
                placeholder="Description (optional)"
                className="h-8"
              />
              <div className="flex items-center justify-end gap-1.5 pt-0.5">
                {editingKey && (
                  <Button type="button" variant="ghost" size="sm" onClick={cancelMilestoneEdit}>
                    Cancel
                  </Button>
                )}
                <Button type="button" variant="secondary" size="sm" onClick={upsertMilestone} disabled={!msName.trim()}>
                  <Plus className="h-3.5 w-3.5" />
                  {editingKey ? "Save milestone" : "Add milestone"}
                </Button>
              </div>
            </div>
            )}
          </section>
        </div>

        <DialogFooter className="shrink-0 flex-wrap gap-y-2">
          {isEdit ? (
            <>
              <span className="text-xs text-faint-foreground">Nothing changes until you save. The team can&apos;t be changed.</span>
              <Button type="button" variant="primary" disabled={!!pending} onClick={saveEdit}>
                {pending ? "Saving..." : "Save changes"}
              </Button>
            </>
          ) : (
            <>
              <div className="flex items-center gap-3">
                <span className="text-xs text-faint-foreground">Only you, the lead, members you add and admins can see a draft</span>
                <div className="flex items-center gap-2">
                  <Switch checked={createMore} onCheckedChange={setCreateMore} id="create-more" />
                  <Label htmlFor="create-more" className="cursor-pointer">
                    Create more
                  </Label>
                </div>
              </div>
              <div className="flex gap-2">
                <Button type="button" variant="outline" disabled={!!pending} onClick={() => submit("draft")}>
                  {pending === "draft" ? "Saving..." : "Save as draft"}
                </Button>
                <Button type="button" variant="primary" disabled={!!pending} onClick={() => submit("publish")}>
                  {pending === "publish" ? "Publishing..." : "Publish"}
                </Button>
              </div>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
