import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, getIssueEditAccess } from "@/lib/auth";
import { getProjectIssues, getAllUsers, getProjectStatuses, getIssueLinks, getIssueStatuses, getActivityReferenceNames, getIssueStatusPresets } from "@/lib/data";
import { ProjectIssueStatusesProvider } from "@/components/shared/issue-statuses-context";
import { commentWhere, isAllowed, projectWhere, statusAccess } from "@/lib/policy";
import { AccessDenied } from "@/components/shared/access-denied";
import { Board } from "@/components/board/board";
import { MilestoneFilterProvider } from "@/components/board/milestone-filter";
import { UserAvatar } from "@/components/shared/user-avatar";
import { ProjectHeaderControls } from "@/components/project/project-header-controls";
import { PublishProjectButton } from "@/components/project/publish-project-button";
import { MilestonesPanel } from "@/components/project/milestones-panel";
import { CreateIssueDialog } from "@/components/issue/create-issue-dialog";
import { IssueDetailModal } from "@/components/issue/issue-detail-modal";
import { parseIssueAttachments } from "@/lib/attachments";
import { toDay } from "@/lib/due-dates";
import { issueStanding, progressOf, statusLookup } from "@/lib/project-status";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/utils";
import { Plus, Calendar, Settings } from "lucide-react";
import Link from "next/link";

export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<{ issue?: string; view?: string }>;
}) {
  const { projectId } = await params;
  const { issue: issueId, view } = await searchParams;

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    include: {
      team: true,
      lead: true,
      milestones: { orderBy: { createdAt: "asc" } },
    },
  });
  if (!project) notFound();

  const user = await getCurrentUser();
  const allowed = await isAllowed(user, { action: "project.read", projectId });
  if (!allowed) {
    return (
      <div className="flex flex-1 flex-col">
        <header className="border-b border-border px-5 py-3">
          <h1 className="text-sm font-semibold text-foreground">Project</h1>
        </header>
        <AccessDenied message="You don't have access to this project." />
      </div>
    );
  }

  const [issues, users, statuses, issueStatuses, canUpdate, canCreateIssue, canAddMilestone, canEditMilestone, canDeleteMilestone] = await Promise.all([
    getProjectIssues(projectId, user),
    getAllUsers(),
    getProjectStatuses(),
    getIssueStatuses(projectId),
    isAllowed(user, { action: "project.update", projectId }),
    isAllowed(user, { action: "issue.create", projectId }),
    isAllowed(user, { action: "milestone.create", projectId }),
    // The same answer for every milestone in the project.
    prisma.project.count({ where: { id: projectId, AND: projectWhere(user, "milestone.update") } }),
    prisma.project.count({ where: { id: projectId, AND: projectWhere(user, "milestone.delete") } }),
  ]);
  const workflowAccess = statusAccess(user, "issue_status");
  const presets = workflowAccess.update ? await getIssueStatusPresets() : [];
  const selectedIssue = issueId ? issues.find((i) => i.id === issueId) : undefined;
  const fullSelectedIssue = selectedIssue
    ? await prisma.issue.findUnique({
        where: { id: selectedIssue.id },
        include: {
          assignees: { select: { userId: true } },
          activity: {
            orderBy: { createdAt: "asc" },
            include: { user: { select: { id: true, name: true, avatarUrl: true } } },
          },
          comments: {
            orderBy: { createdAt: "asc" },
            include: { user: { select: { id: true, name: true, avatarUrl: true } }, attachments: true },
          },
        },
      })
    : null;
  const [editAccess, canDeleteIssue, canComment, editableComments, deletableComments, activityNames, links] = fullSelectedIssue
    ? await Promise.all([
        getIssueEditAccess(fullSelectedIssue.id, user),
        isAllowed(user, { action: "issue.delete", issueId: fullSelectedIssue.id }),
        isAllowed(user, { action: "comment.create", issueId: fullSelectedIssue.id }),
        prisma.issueComment.findMany({ where: { issueId: fullSelectedIssue.id, AND: commentWhere(user, "comment.update") }, select: { id: true } }),
        prisma.issueComment.findMany({ where: { issueId: fullSelectedIssue.id, AND: commentWhere(user, "comment.delete") }, select: { id: true } }),
        getActivityReferenceNames(fullSelectedIssue.activity),
        getIssueLinks(fullSelectedIssue.id, user),
      ])
    : [null, false, false, [], [], {}, { parent: null, subtasks: [], blockedBy: [], blocking: [] }];
  const automaticShare = fullSelectedIssue
    ? issueStanding(
        { status: fullSelectedIssue.status, progress: null },
        statusLookup(issueStatuses),
        issues.filter((i) => i.parentId === fullSelectedIssue.id).map((i) => ({ status: i.status, progress: i.ownProgress })),
      ).share
    : 0;
  const editableCommentIds = new Set(editableComments.map((c) => c.id));
  const deletableCommentIds = new Set(deletableComments.map((c) => c.id));

  return (
    <ProjectIssueStatusesProvider projectId={projectId} statuses={issueStatuses} access={workflowAccess} presets={presets}>
    <MilestoneFilterProvider>
    <div className="flex flex-1 overflow-hidden">
      <div className="flex flex-1 flex-col overflow-hidden">
        <header className="flex flex-col gap-2 border-b border-border px-5 py-3">
          <div className="flex items-center gap-2">
            <span className="text-xs text-faint-foreground">{project.team.identifier}</span>
            <h1 className="text-sm font-semibold text-foreground">{project.name}</h1>
            {project.isDraft && <span className="rounded bg-accent px-1.5 py-0.5 text-[10px] text-muted-foreground">Draft</span>}
            <div className="ml-auto flex items-center gap-2">
              {project.isDraft && canUpdate && <PublishProjectButton projectId={project.id} name={project.name} />}
              <Link
                href={`/projects/${project.id}/settings`}
                className="flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
                title="Project settings"
              >
                <Settings className="h-3.5 w-3.5" />
              </Link>
              {canCreateIssue && (
                <CreateIssueDialog
                  projects={[{ id: project.id, name: project.name, teamId: project.teamId, milestones: project.milestones, status: project.status, isDraft: project.isDraft, teamIdentifier: project.team.identifier }]}
                  users={users}
                  defaultProjectId={project.id}
                  trigger={
                    <Button variant="primary" size="sm">
                      <Plus className="h-3.5 w-3.5" /> New issue
                    </Button>
                  }
                />
              )}
            </div>
          </div>
          <div className="flex items-center gap-3">
            <ProjectHeaderControls projectId={project.id} status={project.status} priority={project.priority} statuses={statuses} canEdit={canUpdate} />
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <UserAvatar user={project.lead} className="h-4 w-4" /> {project.lead.name}
            </span>
            {(project.startDate || project.targetDate) && (
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <Calendar className="h-3.5 w-3.5" />
                {formatDate(project.startDate)} - {formatDate(project.targetDate)}
              </span>
            )}
          </div>
        </header>
        <Board issues={issues} name={`${project.name} issues`} projectId={project.id} milestones={project.milestones} />
      </div>

      <aside className="hidden w-72 shrink-0 flex-col gap-4 overflow-y-auto border-l border-border p-4 lg:flex">
        {project.description && (
          <div className="space-y-1">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Brief</h3>
            <p className="text-sm text-muted-foreground">{project.description}</p>
          </div>
        )}
        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Milestones</h3>
          <MilestonesPanel
            projectId={project.id}
            milestones={project.milestones.map((m) => ({
              ...m,
              progress: progressOf(issues.filter((i) => i.milestoneId === m.id)),
            }))}
            canCreate={canAddMilestone}
            canUpdate={canEditMilestone > 0}
            canDelete={canDeleteMilestone > 0}
          />
        </div>
      </aside>

      {fullSelectedIssue && (
        <IssueDetailModal
          key={fullSelectedIssue.id}
          issue={{
            id: fullSelectedIssue.id,
            projectId: fullSelectedIssue.projectId,
            projectName: project.name,
            title: fullSelectedIssue.title,
            description: fullSelectedIssue.description,
            status: fullSelectedIssue.status,
            category: selectedIssue!.category,
            ownProgress: selectedIssue!.ownProgress,
            automaticShare,
            priority: fullSelectedIssue.priority,
            labels: fullSelectedIssue.labels,
            attachments: parseIssueAttachments(fullSelectedIssue.attachments),
            createdAt: fullSelectedIssue.createdAt.toISOString(),
            dueDate: toDay(fullSelectedIssue.dueDate),
            milestoneId: fullSelectedIssue.milestoneId,
            assigneeIds: fullSelectedIssue.assignees.map((a) => a.userId),
            team: { id: project.team.id, name: project.team.name, icon: project.team.icon, color: project.team.color },
            activity: fullSelectedIssue.activity.map((a) => ({
              id: a.id,
              field: a.field,
              fromValue: a.fromValue,
              toValue: a.toValue,
              createdAt: a.createdAt.toISOString(),
              user: a.user,
            })),
            activityNames,
            links,
            comments: fullSelectedIssue.comments.map((c) => ({
              id: c.id,
              body: c.body,
              createdAt: c.createdAt.toISOString(),
              updatedAt: c.updatedAt.toISOString(),
              parentId: c.parentId,
              user: c.user,
              canEdit: editableCommentIds.has(c.id),
              canDelete: deletableCommentIds.has(c.id),
              attachments: c.attachments.map((a) => ({ id: a.id, fileName: a.fileName, fileType: a.fileType, fileSize: a.fileSize, url: a.url })),
            })),
          }}
          milestones={project.milestones}
          users={users}
          currentUser={user ? { id: user.id, name: user.name, avatarUrl: user.avatarUrl } : undefined}
          canDelete={canDeleteIssue}
          canComment={canComment}
          canAddSubtask={canCreateIssue}
          canEdit={editAccess?.canEdit ?? false}
          editBlockedReason={editAccess?.reason}
          initialTab={view === "activity" ? "activity" : "discussion"}
        />
      )}
    </div>
    </MilestoneFilterProvider>
    </ProjectIssueStatusesProvider>
  );
}
