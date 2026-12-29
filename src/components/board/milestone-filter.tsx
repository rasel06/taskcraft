"use client";

import * as React from "react";

type MilestoneFilter = [string[], React.Dispatch<React.SetStateAction<string[]>>];

const MilestoneFilterContext = React.createContext<MilestoneFilter | null>(null);

// Lets a project's milestone list and its board share one filter.
export function MilestoneFilterProvider({ children }: { children: React.ReactNode }) {
  const filter = React.useState<string[]>([]);
  return <MilestoneFilterContext.Provider value={filter}>{children}</MilestoneFilterContext.Provider>;
}

// The names of the milestones to show; empty shows all. Without a provider the
// caller keeps a filter of its own.
export function useMilestoneFilter(): MilestoneFilter {
  const own = React.useState<string[]>([]);
  return React.useContext(MilestoneFilterContext) ?? own;
}
