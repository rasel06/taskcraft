import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { withoutCreator } from "@/lib/project-members";
import { isAllowed, statusAccess } from "@/lib/policy";
import { getAllUsers, getIssueStatuses, getIssueStatusPresets, getIssueStatusUsage } from "@/lib/data";
import { ProjectWorkflowEditor } from "@/components/settings/issue-workflow";
import { AccessDenied } from "@/components/shared/access-denied";
import { ProjectSettingsForm } from "@/components/project/project-settings-form";
import { ProjectMembersManager } from "@/components/project/project-members-manager";
import { DeleteProjectDialog } from "@/components/project/delete-project-dialog";

const person = { select: { id: true, name: true, email: true, avatarUrl: true, role: { select: { id: true, name: true } } } } as const;

export default async function ProjectSettingsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: {
      creator: person,
      lead: person,
      members: { include: { user: person } },
      team: { select: { members: { select: { userId: true } } } },
      _count: { select: { issues: true } },
    },
  });
  if (!project) notFound();
  const members = withoutCreator(project).map((m) => ({ userId: m.userId, user: m.user }));
  const inTeam = (userId: string) => project.team.members.some((m) => m.userId === userId);
  // Whoever leads it now, its members, and its creator if they're in the team.
  const leads = [project.lead, ...members.map((m) => m.user), ...(project.creator && inTeam(project.creator.id) ? [project.creator] : [])];

  const user = await getCurrentUser();
  const [allowed, canManage, canDelete] = await Promise.all([
    isAllowed(user, { action: "project.read", projectId }),
    isAllowed(user, { action: "project.update", projectId }),
    isAllowed(user, { action: "project.delete", projectId }),
  ]);
  const [issueStatuses, presets, statusUsage] = allowed
    ? await Promise.all([getIssueStatuses(projectId), getIssueStatusPresets(), getIssueStatusUsage(projectId)])
    : [[], [], {}];

  return (
    <div className="flex flex-1 flex-col overflow-y-auto">
      <header className="flex items-center gap-2 border-b border-border px-5 py-3">
        <h1 className="text-sm font-semibold text-foreground">{allowed ? project.name : "Project"}</h1>
        <span className="text-sm text-faint-foreground">Settings</span>
      </header>
      {!allowed ? (
        <AccessDenied />
      ) : (
        <div className="flex flex-col gap-8 p-6">
          <section className="flex flex-col gap-3">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">General</h2>
            <ProjectSettingsForm
              project={{ id: project.id, name: project.name, description: project.description, leadId: project.leadId }}
              leads={leads.filter((u, i) => leads.findIndex((other) => other.id === u.id) === i)}
              canManage={canManage}
            />
          </section>
          <section className="flex flex-col gap-3">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Members</h2>
            <ProjectMembersManager
              projectId={project.id}
              members={members}
              creator={project.creator}
              teamUsers={(await getAllUsers()).filter((u) => inTeam(u.id))}
              leadId={project.leadId}
              canManage={canManage}
              currentUserId={user?.id ?? ""}
            />
          </section>
          <section className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Issue workflow</h2>
              <p className="text-sm text-muted-foreground">The board columns for this project&apos;s issues, in order.</p>
            </div>
            <ProjectWorkflowEditor
              projectId={project.id}
              statuses={issueStatuses}
              presets={presets}
              usage={statusUsage}
              access={statusAccess(user, "issue_status")}
            />
          </section>
          {canDelete && (
            <section className="flex flex-col gap-3 border-t border-border pt-6">
              <div className="flex flex-col gap-1">
                <h2 className="text-xs font-semibold uppercase tracking-wide text-red-600 dark:text-red-400">Danger zone</h2>
                <p className="text-sm text-muted-foreground">
                  Deleting this project permanently removes its issues, milestones, members and workflow.
                </p>
              </div>
              <DeleteProjectDialog projectId={project.id} projectName={project.name} issueCount={project._count.issues} />
            </section>
          )}
        </div>
      )}
    </div>
  );
}
