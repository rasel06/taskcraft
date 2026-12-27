import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getIssueOptions, getVisibleTeams, getAllUsers, getIssueStatusesByProject, getIssueStatusPresets, getSavedFilters } from "@/lib/data";
import { countUnread } from "@/lib/inbox";
import { hasGrant } from "@/lib/policy";
import { Sidebar } from "@/components/layout/sidebar";
import { IssueOptionsProvider } from "@/components/issue/labels";
import { SavedFiltersProvider } from "@/components/board/saved-filters";
import { IssueStatusesProvider } from "@/components/shared/issue-statuses-context";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const currentUser = await getCurrentUser();
  if (!currentUser) redirect("/login");

  const [users, teams, unreadCount, issueOptions, savedFilters] = await Promise.all([
    getAllUsers(),
    getVisibleTeams(currentUser),
    countUnread(currentUser),
    getIssueOptions(),
    getSavedFilters(currentUser.id),
  ]);
  const visibleProjectIds = teams.flatMap((t) => t.projects.map((p) => p.id));
  const canCreateProjects = teams.some((t) => t.canCreateProject);
  const [issueStatusesByProject, issueStatusPresets] = await Promise.all([
    getIssueStatusesByProject(visibleProjectIds),
    canCreateProjects ? getIssueStatusPresets() : Promise.resolve([]),
  ]);

  const safeCurrentUser = {
    id: currentUser.id,
    name: currentUser.name,
    email: currentUser.email,
    avatarUrl: currentUser.avatarUrl,
    role: currentUser.role ? { id: currentUser.role.id, name: currentUser.role.name } : null,
  };

  const permissions = {
    canManageMembers: hasGrant(currentUser, "member.read"),
    canViewAuditLog: hasGrant(currentUser, "audit_log.read"),
    canCreateProjects,
    canUseTrash: hasGrant(currentUser, "issue.delete"),
  };

  return (
    <IssueStatusesProvider byProject={issueStatusesByProject}>
    <IssueOptionsProvider options={issueOptions}>
    <SavedFiltersProvider filters={savedFilters}>
      <div className="flex h-screen w-full overflow-hidden">
        <Sidebar
          currentUser={safeCurrentUser}
          users={users}
          teams={teams}
          permissions={permissions}
          issueStatusPresets={issueStatusPresets}
          unreadCount={unreadCount}
        />
        <main className="flex min-w-0 flex-1 flex-col overflow-y-auto pt-12 print:overflow-visible print:pt-0 md:pt-0">{children}</main>
      </div>
    </SavedFiltersProvider>
    </IssueOptionsProvider>
    </IssueStatusesProvider>
  );
}
