import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getVisibleTeams, getAllUsers, getIssueStatusesByProject, getIssueStatusPresets } from "@/lib/data";
import { countUnread } from "@/lib/inbox";
import { hasGrant } from "@/lib/policy";
import { Sidebar } from "@/components/layout/sidebar";
import { IssueStatusesProvider } from "@/components/shared/issue-statuses-context";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const currentUser = await getCurrentUser();
  if (!currentUser) redirect("/login");

  const [users, teams, unreadCount] = await Promise.all([getAllUsers(), getVisibleTeams(currentUser), countUnread(currentUser)]);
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
  };

  return (
    <IssueStatusesProvider byProject={issueStatusesByProject}>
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
    </IssueStatusesProvider>
  );
}
