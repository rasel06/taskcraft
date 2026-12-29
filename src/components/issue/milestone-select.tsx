"use client";

import { Milestone } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { NO_MILESTONE } from "@/lib/saved-filters";
import type { MilestoneLite } from "@/lib/types";

// The list can't have an empty value.
const NONE = "none";

export function MilestoneSelect({
  milestones,
  value,
  onChange,
  disabled,
  className,
}: {
  milestones: MilestoneLite[];
  value: string | null;
  onChange: (milestoneId: string | null) => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <Select value={value ?? NONE} onValueChange={(v) => onChange(v === NONE ? null : v)} disabled={disabled}>
      <SelectTrigger aria-label="Milestone" className={className}>
        <Milestone className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>{NO_MILESTONE}</SelectItem>
        {milestones.map((m) => (
          <SelectItem key={m.id} value={m.id}>
            {m.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
