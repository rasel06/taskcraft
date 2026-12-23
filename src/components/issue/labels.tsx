"use client";

import * as React from "react";
import { Check, Plus } from "lucide-react";
import { Command, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { MAX_LABEL_LENGTH, parseLabels, sameName, type IssueOptions } from "@/lib/labels";
import { cn } from "@/lib/utils";

const OptionsContext = React.createContext<IssueOptions>({ labels: [], templates: [] });

export function IssueOptionsProvider({ options, children }: { options: IssueOptions; children: React.ReactNode }) {
  return <OptionsContext.Provider value={options}>{children}</OptionsContext.Provider>;
}

export function useIssueOptions() {
  return React.useContext(OptionsContext);
}

// Gray when the label isn't in the shared list.
export function LabelDot({ name }: { name: string }) {
  const { labels } = useIssueOptions();
  const color = labels.find((l) => sameName(l.name, name))?.color ?? "#a1a1aa";
  return <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />;
}

export function LabelChips({ labels, max, className }: { labels: string; max?: number; className?: string }) {
  const names = parseLabels(labels);
  if (names.length === 0) return null;
  const shown = names.slice(0, max);
  return (
    <span className={cn("flex min-w-0 flex-wrap gap-1", className)}>
      {shown.map((name) => (
        <span key={name} className="inline-flex max-w-40 items-center gap-1 rounded-full border border-border bg-background px-1.5 py-0.5 text-[11px] text-foreground">
          <LabelDot name={name} />
          <span className="truncate">{name}</span>
        </span>
      ))}
      {names.length > shown.length && (
        <span className="text-[11px] text-muted-foreground" title={names.slice(shown.length).join(", ")}>
          +{names.length - shown.length}
        </span>
      )}
    </span>
  );
}

// Pick shared labels or type a new one. Reports the result once, when it closes.
export function LabelPicker({ value, onChange }: { value: string[]; onChange: (labels: string[]) => void }) {
  const { labels } = useIssueOptions();
  const [open, setOpen] = React.useState(false);
  const [draft, setDraft] = React.useState<string[]>([]);
  const [search, setSearch] = React.useState("");

  const has = (name: string) => draft.some((l) => sameName(l, name));
  const names = [...labels.map((l) => l.name), ...[...value, ...draft].filter((v) => !labels.some((l) => sameName(l.name, v)))].filter(
    (name, i, all) => all.findIndex((other) => sameName(other, name)) === i,
  );
  const typed = search.trim();
  const matching = names.filter((n) => n.toLowerCase().includes(typed.toLowerCase()));
  const isNew = typed !== "" && !typed.includes(",") && typed.length <= MAX_LABEL_LENGTH && !names.some((n) => sameName(n, typed));

  function change(next: boolean) {
    setOpen(next);
    setSearch("");
    if (next) setDraft(value);
    else if (draft.join() !== value.join()) onChange(draft);
  }

  function toggle(name: string) {
    setDraft(has(name) ? draft.filter((l) => !sameName(l, name)) : [...draft, name]);
    setSearch("");
  }

  return (
    <Popover open={open} onOpenChange={change}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex h-6 items-center gap-1 rounded-full border border-dashed border-input px-2 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <Plus className="h-3 w-3" /> {value.length > 0 ? "Edit labels" : "Add labels"}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-60 p-0" align="start">
        {/* Filtered here, so Enter takes an existing label before adding a new one. */}
        <Command shouldFilter={false}>
          <CommandInput value={search} onValueChange={setSearch} placeholder="Find or type a label" />
          <CommandList className="max-h-56 p-1">
            {matching.length === 0 && !isNew && (
              <p className="px-2 py-3 text-center text-xs text-muted-foreground">{typed ? `Up to ${MAX_LABEL_LENGTH} characters, without commas` : "Type a name and press Enter"}</p>
            )}
            <CommandGroup>
              {matching.map((name) => (
                <CommandItem key={name} value={name} onSelect={() => toggle(name)} className="py-1.5">
                  <Check className={cn("h-3.5 w-3.5", !has(name) && "invisible")} />
                  <LabelDot name={name} />
                  <span className="truncate">{name}</span>
                  {has(name) && <span className="sr-only">selected</span>}
                </CommandItem>
              ))}
              {isNew && (
                <CommandItem value={`add:${typed}`} onSelect={() => toggle(typed)} className="py-1.5">
                  <Plus className="h-3.5 w-3.5" /> Add “{typed}”
                </CommandItem>
              )}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
