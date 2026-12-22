"use client";

import * as React from "react";
import Link from "next/link";
import {
  Search,
  Crown,
  Users,
  FolderKanban,
  Lock,
  Globe2,
  UserCheck,
  ListTree,
  RefreshCw,
  Map,
  Settings,
  Pencil,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { TeamIconBadge } from "@/components/shared/team-icon";
import { CreateTeamDialog } from "@/components/team/create-team-dialog";
import { cn } from "@/lib/utils";
import type { TeamWithProjects, UserLite } from "@/lib/types";

const SUBLINKS = [
  { key: "issues", label: "Issues", icon: ListTree },
  { key: "cycles", label: "Cycles", icon: RefreshCw },
  { key: "roadmaps", label: "Roadmaps", icon: Map },
  { key: "settings", label: "Settings", icon: Settings },
] as const;

export function TeamList({
  teams,
  users,
  currentUserId,
  isAdmin,
}: {
  teams: TeamWithProjects[];
  users: UserLite[];
  currentUserId: string;
  isAdmin: boolean;
}) {
  const [search, setSearch] = React.useState("");

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return teams;
    return teams.filter(
      (t) => t.name.toLowerCase().includes(q) || t.identifier.toLowerCase().includes(q),
    );
  }, [teams, search]);

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="flex items-center gap-2 border-b border-border px-4 py-2.5">
        <div className="relative w-56">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-faint-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search teams..."
            className="h-7 pl-7 text-xs"
          />
        </div>
        <span className="ml-auto text-xs text-faint-foreground">{filtered.length} teams</span>
      </div>

      <div className="flex-1 overflow-y-auto">
        {filtered.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-1 py-24 text-faint-foreground">
            <p className="text-sm">No teams found</p>
          </div>
        ) : (
          filtered.map((t) => {
            const isMember = t.memberIds.includes(currentUserId);
            const canManage = isAdmin || isMember;
            return (
              <div
                key={t.id}
                className="group relative flex items-center gap-3 border-b border-l-4 border-border px-5 py-2.5 hover:bg-muted/40"
                style={{ borderLeftColor: "transparent" }}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  <TeamIconBadge icon={t.icon} color={t.color} className="h-6 w-6 shrink-0" iconClassName="h-3.5 w-3.5" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <Link href={`/teams/${t.id}/issues`} className="truncate text-sm font-medium text-foreground hover:underline">
                        {t.name}
                      </Link>
                      <span className="shrink-0 rounded bg-accent px-1.5 py-0.5 text-[10px] text-muted-foreground">{t.identifier}</span>
                      {isMember && (
                        <span title="Your team">
                          <UserCheck className="h-3.5 w-3.5 text-primary" />
                        </span>
                      )}
                    </div>
                  </div>

                  <span title={t.lead ? `Team lead: ${t.lead.name}` : "No lead"} className="flex w-36 items-center gap-1.5">
                    <Crown className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                    <span className="truncate text-xs font-medium text-foreground">{t.lead?.name ?? "—"}</span>
                  </span>
                  <span className="hidden w-24 items-center justify-end gap-1 text-right text-xs text-faint-foreground sm:flex">
                    <Users className="h-3.5 w-3.5 shrink-0" />
                    {t.memberIds.length} member{t.memberIds.length === 1 ? "" : "s"}
                  </span>
                  <span className="hidden w-24 items-center justify-end gap-1 text-right text-xs text-faint-foreground md:flex">
                    <FolderKanban className="h-3.5 w-3.5 shrink-0" />
                    {t.projects.length} project{t.projects.length === 1 ? "" : "s"}
                  </span>
                  <span title={t.isPrivate ? "Private" : "Public"} className="flex w-6 justify-center">
                    {t.isPrivate ? (
                      <Lock className="h-3.5 w-3.5 text-faint-foreground" />
                    ) : (
                      <Globe2 className="h-3.5 w-3.5 text-faint-foreground" />
                    )}
                  </span>
                </div>

                <div className="flex shrink-0 items-center gap-0.5">
                  {SUBLINKS.map((link) => {
                    const Icon = link.icon;
                    return (
                      <Link
                        key={link.key}
                        href={`/teams/${t.id}/${link.key}`}
                        title={link.label}
                        aria-label={`${t.name} ${link.label}`}
                        className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </Link>
                    );
                  })}
                  {canManage && (
                    <CreateTeamDialog
                      teams={teams}
                      users={users}
                      currentUserId={currentUserId}
                      team={t}
                      trigger={
                        <button
                          type="button"
                          title="Edit team"
                          aria-label={`Edit ${t.name}`}
                          className={cn(
                            "flex h-7 w-7 items-center justify-center rounded-md text-blue-600",
                            "hover:bg-blue-50 hover:text-blue-700 dark:text-blue-400 dark:hover:bg-blue-950/40",
                          )}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                      }
                    />
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
