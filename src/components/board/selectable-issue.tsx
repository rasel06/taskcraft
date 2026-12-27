"use client";

import * as React from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";

// Puts a checkbox beside a card or row while issues are being selected. What is
// inside is inert then, so a click anywhere on it selects instead of opening.
export function SelectableIssue({
  selecting,
  selected,
  disabled,
  label,
  onToggle,
  children,
}: {
  selecting: boolean;
  selected: boolean;
  disabled: boolean;
  label: string;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  if (!selecting) return children;
  return (
    <div
      onClick={disabled ? undefined : onToggle}
      title={disabled ? "You can't edit this issue" : undefined}
      className={cn(
        "flex items-center gap-2 rounded-md pl-1.5",
        disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer",
        selected && "bg-primary-soft-bg ring-1 ring-primary",
      )}
    >
      <Checkbox
        checked={selected}
        disabled={disabled}
        aria-label={label}
        onClick={(e) => e.stopPropagation()}
        onCheckedChange={onToggle}
        className="bg-background"
      />
      <div inert className="min-w-0 flex-1">
        {children}
      </div>
    </div>
  );
}
