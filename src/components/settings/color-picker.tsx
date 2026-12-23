"use client";

import { Check } from "lucide-react";
import { PROJECT_STATUS_COLORS, isHexColor } from "@/lib/project-status";
import { cn } from "@/lib/utils";

export function ColorPicker({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  const current = isHexColor(value) ? value.toLowerCase() : "#71717a";
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {PROJECT_STATUS_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          title={c}
          aria-pressed={current === c}
          onClick={() => onChange(c)}
          className={cn(
            "flex h-6 w-6 items-center justify-center rounded-full ring-offset-2 ring-offset-background",
            current === c && "ring-2 ring-foreground",
          )}
          style={{ backgroundColor: c }}
        >
          {current === c && <Check className="h-3.5 w-3.5 text-white" />}
        </button>
      ))}
      <label
        title="Custom color"
        className="relative ml-1 flex h-6 cursor-pointer items-center gap-1 rounded-md border border-border px-1.5 text-[11px] text-muted-foreground hover:bg-muted"
      >
        <span className="h-3 w-3 rounded-full" style={{ backgroundColor: current }} />
        Custom
        <input type="color" value={current} onChange={(e) => onChange(e.target.value)} className="absolute inset-0 cursor-pointer opacity-0" />
      </label>
    </div>
  );
}
