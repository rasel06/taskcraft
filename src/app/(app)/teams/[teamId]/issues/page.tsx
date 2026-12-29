import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { isAllowed, projectWhere } from "@/lib/policy";
import { getTeamIssues, getAllUsers } from "@/lib/data";
import { Board } from "@/components/board/board";
import { AccessDenied } from "@/components/shared/access-denied";
import { CreateIssueDialog } from "@/components/issue/create-issue-dialog";
import { Button } from "@/components/ui/button";
import { Plus } from "lucide-react";

export default async function TeamIssuesPage({ params }: { params: Promise<{ teamId: string }> }) {
  const { teamId } = await params;
  const user = await getCurrentUser();
  const team = await prisma.team.findUnique({
    where: { id: teamId },
    include: {
      projects: {
        where: projectWhere(user, "issue.create"),
        include: { milestones: { orderBy: { createdAt: "asc" }, select: { id: true, name: true } } },
      },
      _count: { select: { projects: { where: projectWhere(user, "project.read") } } },
    },
  });
  if (!team) notFound();

  const allowed = await isAllowed(user, { action: "team.read", teamId });
  if (!allowed) {
    return (
      <div className="flex flex-1 flex-col">
        <TeamHeader name={team.name} />
        <AccessDenied />
      </div>
    );
  }

  const [issues, users] = await Promise.all([getTeamIssues(teamId, user), getAllUsers()]);
  const projects = team.projects.map((p) => ({
    id: p.id,
    name: p.name,
    teamId: p.teamId,
    milestones: p.milestones,
    status: p.status,
    isDraft: p.isDraft,
    teamIdentifier: team.identifier,
  }));

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <TeamHeader name={team.name}>
        {projects.length > 0 && (
          <CreateIssueDialog
            projects={projects}
            users={users}
            trigger={
              <Button variant="primary" size="sm">
                <Plus className="h-3.5 w-3.5" /> New issue
              </Button>
            }
          />
        )}
      </TeamHeader>
      <Board issues={issues} name={`${team.name} issues`} showProject={team._count.projects > 1} />
    </div>
  );
}

function TeamHeader({ name, children }: { name: string; children?: React.ReactNode }) {
  return (
    <header className="flex items-center gap-2 border-b border-border px-5 py-3">
      <h1 className="text-sm font-semibold text-foreground">{name}</h1>
      <span className="text-sm text-faint-foreground">Issues</span>
      <div className="ml-auto">{children}</div>
    </header>
  );
}
