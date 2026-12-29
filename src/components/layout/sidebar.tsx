"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Gauge, Inbox, ListChecks, LayoutGrid, Map, BarChart3, Plus, FolderKanban, PanelLeftClose, PanelLeftOpen, Menu, Users, UsersRound, ScrollText, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useStoredValue } from "@/lib/use-stored-value";
import { SearchModal } from "@/components/search/search-modal";
import { AccountMenu } from "@/components/layout/account-menu";
import { ThemeToggle } from "@/components/theme-toggle";
import { CreateProjectDrawer } from "@/components/project/create-project-drawer";
import { CreateIssueDialog } from "@/components/issue/create-issue-dialog";
import { useUnreadCount } from "@/components/inbox/use-unread-count";
import { HelpDialog } from "@/components/help-dialog";
import { Button } from "@/components/ui/button";
import type { TeamWithProjects, UserLite } from "@/lib/types";
import type { IssueStatusPresetDef } from "@/lib/project-status";

const CORE_LINKS = [
  { href: "/dashboard", label: "Dashboard", icon: Gauge },
  { href: "/inbox", label: "Inbox", icon: Inbox },
  { href: "/my-issues", label: "My Issues", icon: ListChecks },
  { href: "/projects", label: "Projects", icon: FolderKanban },
  { href: "/teams", label: "Teams", icon: UsersRound },
  { href: "/views", label: "Views", icon: LayoutGrid },
  { href: "/roadmaps", label: "Roadmaps", icon: Map },
  { href: "/reports", label: "Reports", icon: BarChart3 },
];

const COLLAPSE_KEY = "taskcraft.sidebar.collapsed";

export function Sidebar({
  currentUser,
  users,
  teams,
  permissions,
  issueStatusPresets,
  unreadCount,
}: {
  currentUser: UserLite | null;
  users: UserLite[];
  teams: TeamWithProjects[];
  permissions?: { canManageMembers: boolean; canViewAuditLog: boolean; canUseTrash: boolean; canCreateProjects: boolean };
  // Preset library for the New Project workflow picker (only loaded for creators).
  issueStatusPresets?: IssueStatusPresetDef[];
  unreadCount: number;
}) {
  const pathname = usePathname();
  const unread = useUnreadCount(unreadCount);
  const [storedCollapsed, setStoredCollapsed] = useStoredValue(COLLAPSE_KEY);
  const collapsed = storedCollapsed === "1";
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [lastPathname, setLastPathname] = React.useState(pathname);

  if (pathname !== lastPathname) {
    setLastPathname(pathname);
    setMobileOpen(false);
  }

  function toggleCollapsed() {
    setStoredCollapsed(collapsed ? "0" : "1");
  }

  const issueProjects = teams.flatMap((t) =>
    t.projects.filter((p) => p.canCreateIssue).map((p) => ({ ...p, teamIdentifier: t.identifier })),
  );

  const manageLinks = [
    permissions?.canManageMembers && { href: "/members", label: "Members", icon: Users },
    permissions?.canViewAuditLog && { href: "/audit-log", label: "Audit Log", icon: ScrollText },
    permissions?.canUseTrash && { href: "/trash", label: "Trash", icon: Trash2 },
  ].filter((l): l is { href: string; label: string; icon: typeof Users } => Boolean(l));

  return (
    <>
      <button
        onClick={() => setMobileOpen(true)}
        title="Open menu"
        className="fixed left-2 top-2 z-30 flex h-8 w-8 items-center justify-center rounded-md border border-border bg-background text-muted-foreground shadow-sm print:hidden md:hidden"
      >
        <Menu className="h-4 w-4" />
        {unread > 0 && <span className="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-primary" />}
      </button>
      {mobileOpen && (
        <div
          onClick={() => setMobileOpen(false)}
          className="fixed inset-0 z-40 bg-black/40 md:hidden"
        />
      )}
      <aside
      className={cn(
        "fixed inset-y-0 left-0 z-50 flex h-full w-64 shrink-0 -translate-x-full flex-col border-r border-border bg-background transition-transform duration-150 print:hidden md:static md:z-auto md:translate-x-0 md:transition-[width]",
        mobileOpen && "translate-x-0",
        collapsed && "md:w-14",
      )}
    >
      <div className={cn("flex items-center gap-2 px-3 pt-3", collapsed && "flex-col gap-1.5 px-2")}>
        <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-primary text-xs font-bold text-primary-foreground">
          T
        </div>
        {!collapsed && (
          <>
            <span className="flex-1 truncate text-sm font-semibold text-foreground">TaskCraft</span>
            <HelpDialog />
          </>
        )}
        <button
          onClick={toggleCollapsed}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          {collapsed ? <PanelLeftOpen className="h-3.5 w-3.5" /> : <PanelLeftClose className="h-3.5 w-3.5" />}
        </button>
      </div>

      <div className={cn("flex flex-col gap-2 px-3 pt-3", collapsed && "px-2")}>
        <SearchModal teamIdentifiers={teams.map((t) => t.identifier)} collapsed={collapsed} />
        <div className={cn("flex gap-1.5", collapsed && "flex-col")}>
          {issueProjects.length > 0 && (
            <CreateIssueDialog
              projects={issueProjects}
              users={users}
              trigger={
                collapsed ? (
                  <Button variant="secondary" size="sm" className="w-full px-0" title="New issue">
                    <Plus className="h-3.5 w-3.5" />
                  </Button>
                ) : (
                  <Button variant="secondary" size="sm" className="flex-1">
                    <Plus className="h-3.5 w-3.5" /> Issue
                  </Button>
                )
              }
            />
          )}
          {permissions?.canCreateProjects && (
            <CreateProjectDrawer
              teams={teams.filter((t) => t.canCreateProject)}
              users={users}
              issueStatusPresets={issueStatusPresets ?? []}
              currentUserId={currentUser?.id ?? ""}
              trigger={
                collapsed ? (
                  <Button variant="outline" size="sm" className="w-full px-0" title="New project">
                    <Plus className="h-3.5 w-3.5" />
                  </Button>
                ) : (
                  <Button variant="outline" size="sm" className="flex-1">
                    <Plus className="h-3.5 w-3.5" /> Project
                  </Button>
                )
              }
            />
          )}
        </div>
      </div>

      <nav className={cn("flex flex-col gap-0.5 px-3 pt-3", collapsed && "px-2")}>
        {CORE_LINKS.map((link) => {
          const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
          const Icon = link.icon;
          const badge = link.href === "/inbox" ? unread : 0;
          return (
            <Link
              key={link.href}
              href={link.href}
              title={collapsed ? link.label : undefined}
              className={cn(
                "relative flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted",
                collapsed && "justify-center px-0",
                active ? "bg-primary-soft-bg text-primary-soft-text" : "text-muted-foreground",
              )}
            >
              <Icon className="h-4 w-4 shrink-0" />
              {!collapsed && link.label}
              {badge > 0 &&
                (collapsed ? (
                  <span className="absolute right-1.5 top-1 h-2 w-2 rounded-full bg-primary" aria-label={`${badge} unread`} />
                ) : (
                  <span className="ml-auto rounded-full bg-primary px-1.5 text-[11px] font-medium leading-[18px] text-primary-foreground" aria-label={`${badge} unread`}>
                    {badge > 99 ? "99+" : badge}
                  </span>
                ))}
            </Link>
          );
        })}
      </nav>

      {manageLinks.length > 0 && (
        <nav className={cn("flex flex-col gap-0.5 px-3 pt-2", collapsed && "px-2")}>
          {manageLinks.map((link) => {
            const active = pathname === link.href || pathname.startsWith(`${link.href}/`);
            const Icon = link.icon;
            return (
              <Link
                key={link.href}
                href={link.href}
                title={collapsed ? link.label : undefined}
                className={cn(
                  "flex items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted",
                  collapsed && "justify-center px-0",
                  active ? "bg-primary-soft-bg text-primary-soft-text" : "text-muted-foreground",
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!collapsed && link.label}
              </Link>
            );
          })}
        </nav>
      )}

      <div className="flex-1 overflow-y-auto" />

      <div className={cn("flex items-center gap-2 border-t border-border px-2 py-2", collapsed && "flex-col gap-1.5")}>
        <div className={cn("min-w-0 flex-1", collapsed && "flex-none")}>
          <AccountMenu currentUser={currentUser} collapsed={collapsed} />
        </div>
        {!collapsed && <ThemeToggle />}
      </div>
      </aside>
    </>
  );
}
