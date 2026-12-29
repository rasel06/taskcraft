"use client";

import * as React from "react";
import Link from "next/link";
import { ChartColumn, Table2 } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { DashboardWeek } from "@/lib/dashboard";
import { formatDay } from "@/lib/due-dates";
import { cn } from "@/lib/utils";

const SERIES = [
  { key: "created", label: "New", color: "bg-chart-new" },
  { key: "closed", label: "Closed", color: "bg-chart-closed" },
] as const;

// Whole-number gridlines, four steps at most.
function axisTicks(max: number): number[] {
  let step = 1;
  for (let i = 0; max / step > 4; i++) step = [1, 2, 5][i % 3] * 10 ** Math.floor(i / 3);
  return Array.from({ length: Math.max(1, Math.ceil(max / step)) + 1 }, (_, i) => i * step);
}

export function WeeklyChart({ weeks }: { weeks: DashboardWeek[] }) {
  const [asTable, setAsTable] = React.useState(false);
  const ticks = axisTicks(Math.max(...weeks.flatMap((w) => [w.created, w.closed])));
  const top = ticks[ticks.length - 1];
  const range = (w: DashboardWeek) => `${formatDay(w.start, false)} – ${formatDay(w.end, false)}`;
  const href = (w: DashboardWeek, key: (typeof SERIES)[number]["key"]) => `/views?${key}=${w.start}`;
  const Icon = asTable ? ChartColumn : Table2;

  return (
    <div className="flex flex-1 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        {SERIES.map((s) => (
          <span key={s.key} className="flex items-center gap-1.5">
            <span className={cn("h-2.5 w-2.5 rounded-sm", s.color)} />
            {s.label}
            <span className="font-semibold text-foreground">{weeks.reduce((n, w) => n + w[s.key], 0)}</span>
          </span>
        ))}
        <button
          type="button"
          onClick={() => setAsTable(!asTable)}
          className="ml-auto flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        >
          <Icon className="h-3.5 w-3.5" /> {asTable ? "Show chart" : "Show table"}
        </button>
      </div>

      {asTable ? (
        <table className="w-full text-xs">
          <thead className="text-left text-muted-foreground">
            <tr>
              <th className="py-1.5 font-medium">Week</th>
              {SERIES.map((s) => (
                <th key={s.key} className="py-1.5 text-right font-medium">{s.label}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border tabular-nums text-foreground">
            {weeks.map((w) => (
              <tr key={w.start}>
                <td className="py-1.5">{range(w)}</td>
                {SERIES.map((s) => (
                  <td key={s.key} className="py-1.5 text-right">
                    {w[s.key] > 0 ? (
                      <Link href={href(w, s.key)} aria-label={`${w[s.key]} ${s.label.toLowerCase()}, ${range(w)}`} className="underline decoration-input underline-offset-2 hover:decoration-current">
                        {w[s.key]}
                      </Link>
                    ) : (
                      0
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <div className="flex gap-2">
          <div aria-hidden className="relative h-48 w-6 shrink-0 text-right text-[10px] tabular-nums text-muted-foreground">
            {ticks.map((t) => (
              <span key={t} className="absolute right-0 translate-y-1/2" style={{ bottom: `${(t / top) * 100}%` }}>{t}</span>
            ))}
          </div>
          <div className="min-w-0 flex-1">
            <div className="relative h-48">
              {ticks.map((t) => (
                <span key={t} aria-hidden className={cn("absolute inset-x-0 h-px", t === 0 ? "bg-input" : "bg-accent")} style={{ bottom: `${(t / top) * 100}%` }} />
              ))}
              <div className="absolute inset-0 flex">
                {weeks.map((w, i) => (
                  <Tooltip key={w.start} delayDuration={0}>
                    <TooltipTrigger asChild>
                      <div className="flex h-full min-w-0 flex-1 gap-0.5 rounded-t-md px-1 hover:bg-muted/60">
                        {/* The space above and beside a bar belongs to it, so that short ones are easy to hit. */}
                        {SERIES.map((s, side) =>
                          w[s.key] === 0 ? (
                            <span key={s.key} className="flex-1" />
                          ) : (
                            <Link
                              key={s.key}
                              href={href(w, s.key)}
                              aria-label={`${w[s.key]} ${s.label.toLowerCase()}, ${range(w)}`}
                              className={cn(
                                "group/bar flex h-full min-w-0 flex-1 items-end rounded-t focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                                side === 0 && "justify-end",
                              )}
                            >
                              <span className={cn("w-full max-w-6 rounded-t group-hover/bar:brightness-110", s.color)} style={{ height: `${(w[s.key] / top) * 100}%` }} />
                            </Link>
                          ),
                        )}
                      </div>
                    </TooltipTrigger>
                    <TooltipContent className="flex flex-col gap-1 px-2.5 py-1.5">
                      <span className="text-muted-foreground">{i === weeks.length - 1 ? "This week" : range(w)}</span>
                      {SERIES.map((s) => (
                        <span key={s.key} className="flex items-center gap-1.5">
                          <span className={cn("h-0.5 w-3 rounded-full", s.color)} />
                          <span className="font-semibold tabular-nums">{w[s.key]}</span>
                          <span className="text-muted-foreground">{s.label}</span>
                        </span>
                      ))}
                    </TooltipContent>
                  </Tooltip>
                ))}
              </div>
            </div>
            <div aria-hidden className="mt-1.5 flex text-center text-[10px] text-muted-foreground">
              {weeks.map((w, i) => (
                // Fewer dates in a narrow card, counted from the current week.
                // Aligned to the end when it is wider than its week, so the last one stays inside.
                <span key={w.start} className="flex min-w-0 flex-1 justify-end whitespace-nowrap @3xs:justify-center">
                  <span className={(weeks.length - 1 - i) % 4 === 0 ? "" : (weeks.length - 1 - i) % 2 === 0 ? "hidden @3xs:inline" : "hidden @md:inline"}>{formatDay(w.start, false)}</span>
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
