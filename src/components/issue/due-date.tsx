"use client";

import * as React from "react";
import { CalendarClock, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { dueLabel, dueState, formatDay, today, type DueState } from "@/lib/due-dates";
import { cn } from "@/lib/utils";

const STATE_STYLE: Record<DueState, string> = {
  none: "",
  overdue: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-400",
  soon: "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-400",
  later: "bg-muted text-muted-foreground",
};

// `compact` is for one-line cards: short wording, and only dates that need attention.
export function DueBadge({ dueDate, closed, compact }: { dueDate: string | null; closed: boolean; compact?: boolean }) {
  const state = dueState({ dueDate, closed });
  if (!dueDate || (compact && state === "later")) return null;
  return (
    <span
      title={`Due ${formatDay(dueDate)}`}
      aria-label={`Due ${formatDay(dueDate)}${state === "overdue" ? ", overdue" : ""}`}
      className={cn("inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-medium", STATE_STYLE[state])}
    >
      <CalendarClock className="h-3 w-3" />
      {closed ? `Due ${formatDay(dueDate, false)}` : dueLabel(dueDate, today(), compact)}
    </span>
  );
}

// The calendar works with local dates; only their year, month and day count.
const toLocal = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const fromLocal = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

export function DueDatePicker({
  value,
  onChange,
  disabled,
  placeholder = "Due date",
  clearable = !!value,
  className,
}: {
  value: string | null;
  onChange: (day: string | null) => void;
  disabled?: boolean;
  placeholder?: string;
  // Offers to remove the date. By default only when there is one.
  clearable?: boolean;
  className?: string;
}) {
  const [open, setOpen] = React.useState(false);

  function choose(day: string | null) {
    setOpen(false);
    if (day !== value || (day === null && clearable)) onChange(day);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          disabled={disabled}
          aria-label={value ? `Due date: ${formatDay(value)}` : "Set due date"}
          className={cn(
            "flex h-8 items-center gap-1.5 rounded-md border border-input bg-background px-2 text-xs text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-70",
            className,
          )}
        >
          <CalendarClock className="h-3.5 w-3.5 text-muted-foreground" />
          {value ? formatDay(value) : <span className="text-muted-foreground">{placeholder}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          autoFocus
          today={toLocal(today())}
          defaultMonth={toLocal(value ?? today())}
          selected={value ? toLocal(value) : undefined}
          onSelect={(date) => choose(date ? fromLocal(date) : value)}
        />
        {clearable && (
          <div className="border-t border-border p-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => choose(null)}>
              <X className="h-3.5 w-3.5" /> Remove due date
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
