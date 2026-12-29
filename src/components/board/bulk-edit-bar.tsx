"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CircleDot, Flag, Gauge, Milestone, Minus, Plus, Tag, UserRound, X } from "lucide-react";
import { toast } from "sonner";
import { getBulkAssignees, updateIssues } from "@/actions/issues";
import { DueDatePicker } from "@/components/issue/due-date";
import { LabelDot, useIssueOptions } from "@/components/issue/labels";
import { useSharedIssueStatuses } from "@/components/shared/issue-statuses-context";
import { PriorityIcon } from "@/components/shared/priority-icon";
import { ProjectStatusIcon } from "@/components/shared/project-status-icon";
import { Button } from "@/components/ui/button";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { callAction } from "@/lib/action-result";
import type { BulkChange, BulkResult } from "@/lib/bulk-edit";
import { PRIORITIES } from "@/lib/constants";
import type { IssueView } from "@/lib/issue-view";
import type { MilestoneLite } from "@/lib/types";
import { NO_MILESTONE } from "@/lib/saved-filters";
import { MAX_LABEL_LENGTH, parseLabels, sameName } from "@/lib/labels";

const issueCount = (n: number) => `${n} ${n === 1 ? "issue" : "issues"}`;

function report({ changed, unchanged, failed }: BulkResult) {
  const same = unchanged.length > 0 ? `${issueCount(unchanged.length)} already had this` : undefined;
  if (failed.length > 0) {
    const reasons = [...new Set(failed.map((f) => f.reason))].map(
      (reason) => `${failed.filter((f) => f.reason === reason).map((f) => f.id).join(", ")}: ${reason}`,
    );
    toast.warning(`${issueCount(changed.length)} updated, ${failed.length} not`, { description: reasons.join(" "), duration: 12_000 });
  } else if (changed.length > 0) toast.success(`${issueCount(changed.length)} updated`, { description: same });
  else toast.info("Nothing to change", { description: same });
}

// Changes the selected issues. Every choice is saved at once.
export function BulkEditBar({
  selected,
  milestones = [],
  allSelected,
  onSelectAll,
  onClear,
  onClose,
}: {
  selected: IssueView[];
  // Of the project all the issues are in.
  milestones?: MilestoneLite[];
  allSelected: boolean;
  onSelectAll: () => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const [saving, setSaving] = React.useState(false);
  const [people, setPeople] = React.useState<{ id: string; name: string }[] | null>(null);
  const statuses = useSharedIssueStatuses(selected.map((i) => i.projectId));
  const { labels: sharedLabels } = useIssueOptions();
  const disabled = saving || selected.length === 0;
  const ids = selected.map((i) => i.id);

  async function apply(change: BulkChange) {
    setSaving(true);
    try {
      report(await callAction(updateIssues(ids, change)));
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update the issues");
    } finally {
      setSaving(false);
    }
  }

  async function loadPeople() {
    setPeople(null);
    try {
      setPeople(await callAction(getBulkAssignees(ids)));
    } catch (err) {
      setPeople([]);
      toast.error(err instanceof Error ? err.message : "Failed to load people");
    }
  }

  const assigned = [...new Map(selected.flatMap((i) => i.assignees).map((a) => [a.id, a])).values()].sort((a, b) => a.name.localeCompare(b.name));
  const used = selected
    .flatMap((i) => parseLabels(i.labels))
    .filter((name, i, all) => all.findIndex((other) => sameName(other, name)) === i)
    .sort((a, b) => a.localeCompare(b));
  const known = [...sharedLabels.map((l) => l.name), ...used.filter((name) => !sharedLabels.some((l) => sameName(l.name, name)))];

  return (
    <div role="toolbar" aria-label="Change selected issues" className="flex flex-wrap items-center gap-2 border-t border-border bg-background px-4 py-2.5 shadow-sm">
      <span className="text-xs font-medium text-foreground" aria-live="polite">
        {saving ? "Saving…" : `${issueCount(selected.length)} selected`}
      </span>
      <Button variant="ghost" size="sm" className="h-7 text-xs" disabled={saving} onClick={allSelected && selected.length > 0 ? onClear : onSelectAll}>
        {allSelected && selected.length > 0 ? "Clear" : "Select all"}
      </Button>

      <Picker
        label="Status"
        icon={<CircleDot />}
        disabled={disabled}
        empty="These projects have no status in common"
        groups={[
          {
            options: statuses.map((s) => ({
              key: s.id,
              name: s.name,
              icon: <ProjectStatusIcon status={s} />,
              pick: () => apply({ status: s.name }),
            })),
          },
        ]}
      />
      <Picker
        label="Priority"
        icon={<Flag />}
        disabled={disabled}
        groups={[{ options: PRIORITIES.map((p) => ({ key: p, name: p, icon: <PriorityIcon priority={p} />, pick: () => apply({ priority: p }) })) }]}
      />
      {milestones.length > 0 && (
        <Picker
          label="Milestone"
          icon={<Milestone />}
          disabled={disabled}
          groups={[
            {
              options: [
                ...milestones.map((m) => ({ key: m.id, name: m.name, icon: <Milestone />, pick: () => apply({ milestoneId: m.id }) })),
                { key: "none", name: NO_MILESTONE, icon: <Minus />, pick: () => apply({ milestoneId: null }) },
              ],
            },
          ]}
        />
      )}
      <Picker
        label="Progress"
        icon={<Gauge />}
        disabled={disabled}
        groups={[
          {
            options: [null, 0, 10, 20, 30, 40, 50, 60, 70, 80, 90].map((p) => ({
              key: String(p),
              name: p === null ? "Automatic" : `${p}%`,
              icon: <Gauge />,
              pick: () => apply({ progress: p }),
            })),
          },
        ]}
      />
      <Picker
        label="Assignee"
        icon={<UserRound />}
        disabled={disabled}
        onOpen={loadPeople}
        empty={people ? "Nobody found" : "Loading…"}
        // Nothing until people are loaded, or "Unassign" would be first and preselected.
        groups={!people ? [] : [
          { heading: "Assign", options: people.map((p) => ({ key: `add-${p.id}`, name: p.name, icon: <Plus />, pick: () => apply({ addAssigneeId: p.id }) })) },
          { heading: "Unassign", options: assigned.map((p) => ({ key: `remove-${p.id}`, name: p.name, icon: <Minus />, pick: () => apply({ removeAssigneeId: p.id }) })) },
        ]}
      />
      <Picker
        label="Labels"
        icon={<Tag />}
        disabled={disabled}
        empty="Type a name to add a new label"
        groups={[
          { heading: "Add", options: known.map((name) => ({ key: `add-${name}`, name, icon: <LabelDot name={name} />, pick: () => apply({ addLabel: name }) })) },
          { heading: "Remove", options: used.map((name) => ({ key: `remove-${name}`, name, icon: <Minus />, pick: () => apply({ removeLabel: name }) })) },
        ]}
        onCreate={(name) => apply({ addLabel: name })}
      />
      <DueDatePicker value={null} clearable disabled={disabled} onChange={(dueDate) => apply({ dueDate })} className="h-7" />

      <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs" onClick={onClose}>
        <X className="h-3.5 w-3.5" /> Done
      </Button>
    </div>
  );
}

interface Option {
  key: string;
  name: string;
  icon: React.ReactNode;
  pick: () => void;
}

// A button that opens a searchable list and closes after one choice.
function Picker({
  label,
  icon,
  disabled,
  groups,
  empty = "Nothing found",
  onOpen,
  onCreate,
}: {
  label: string;
  icon: React.ReactNode;
  disabled: boolean;
  groups: { heading?: string; options: Option[] }[];
  empty?: string;
  onOpen?: () => void;
  // Offers what was typed as a new name.
  onCreate?: (name: string) => void;
}) {
  const [open, setOpen] = React.useState(false);
  const [search, setSearch] = React.useState("");
  const typed = search.trim();
  const shown = groups
    .map((g) => ({ ...g, options: g.options.filter((o) => o.name.toLowerCase().includes(typed.toLowerCase())) }))
    .filter((g) => g.options.length > 0);
  const isNew =
    !!onCreate && typed !== "" && !typed.includes(",") && typed.length <= MAX_LABEL_LENGTH && !groups.some((g) => g.options.some((o) => sameName(o.name, typed)));

  function change(next: boolean) {
    setOpen(next);
    setSearch("");
    if (next) onOpen?.();
  }

  function pick(action: () => void) {
    change(false);
    action();
  }

  return (
    <Popover open={open} onOpenChange={change}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" disabled={disabled} className="h-7 gap-1.5 text-xs [&_svg]:h-3.5 [&_svg]:w-3.5">
          {icon} {label}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-60 p-0" align="start">
        <Command shouldFilter={false} label={label}>
          <CommandInput value={search} onValueChange={setSearch} placeholder={onCreate ? "Find or type a name" : "Find"} />
          <CommandList className="max-h-64 p-1">
            {shown.length === 0 && !isNew && <p className="px-2 py-3 text-center text-xs text-muted-foreground">{empty}</p>}
            {shown.map((g) => (
              <CommandGroup key={g.heading ?? label} heading={g.heading}>
                {g.options.map((o) => (
                  <CommandItem key={o.key} value={o.key} onSelect={() => pick(o.pick)} className="py-1.5 [&_svg]:h-3.5 [&_svg]:w-3.5">
                    {o.icon}
                    <span className="truncate">{o.name}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            ))}
            {isNew && (
              <CommandItem value={`new:${typed}`} onSelect={() => pick(() => onCreate(typed))} className="py-1.5">
                <Plus className="h-3.5 w-3.5" /> Add “{typed}”
              </CommandItem>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
