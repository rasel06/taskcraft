import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { isAllowed, statusAccess } from "@/lib/policy";
import { getAllUsers, getIssueStatuses, getIssueStatusPresets, getIssueStatusUsage } from "@/lib/data";
import { ProjectWorkflowEditor } from "@/components/settings/issue-workflow";
import { AccessDenied } from "@/components/shared/access-denied";
import { ProjectSettingsForm } from "@/components/project/project-settings-form";
import { ProjectMembersManager } from "@/components/project/project-members-manager";
import { DeleteProjectDialog } from "@/components/project/delete-project-dialog";

export default async function ProjectSettingsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: {
      members: {
        include: {
          user: { select: { id: true, name: true, email: true, avatarUrl: true, role: { select: { id: true, name: true } } } },
        },
      },
      team: { select: { members: { select: { userId: true } } } },
      _count: { select: { issues: true } },
    },
  });
  if (!project) notFound();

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
              members={project.members.map((m) => m.user)}
              canManage={canManage}
            />
          </section>
          <section className="flex flex-col gap-3">
            <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Members</h2>
            <ProjectMembersManager
              projectId={project.id}
              members={project.members.map((m) => ({ userId: m.userId, user: m.user }))}
              teamUsers={(await getAllUsers()).filter((u) => project.team.members.some((m) => m.userId === u.id))}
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
