import { FolderKanban, Plus } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { getProjectSetups, getProjectsOverview, getVisibleTeams, getAllUsers, getProjectStatuses, getIssueStatusPresets } from "@/lib/data";
import { ProjectList } from "@/components/project/project-list";
import { CreateProjectDrawer } from "@/components/project/create-project-drawer";
import { Button } from "@/components/ui/button";

export default async function ProjectsPage() {
  const user = await getCurrentUser();
  const [projects, teams, users, statuses] = await Promise.all([
    getProjectsOverview(user, { drafts: true }),
    getVisibleTeams(user),
    getAllUsers(),
    getProjectStatuses(),
  ]);
  const creatableTeams = teams.filter((t) => t.canCreateProject);
  const issueStatusPresets = await getIssueStatusPresets();
  const setups = await getProjectSetups(user, projects.filter((p) => p.canManage).map((p) => p.id));

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <header className="flex items-center gap-2 border-b border-border px-5 py-3">
        <FolderKanban className="h-4 w-4 text-muted-foreground" />
        <h1 className="text-sm font-semibold text-foreground">Projects</h1>
        {creatableTeams.length > 0 && (
          <div className="ml-auto">
            <CreateProjectDrawer
              teams={creatableTeams}
              users={users}
              issueStatusPresets={issueStatusPresets}
              currentUserId={user?.id ?? ""}
              trigger={
                <Button variant="primary" size="sm">
                  <Plus className="h-3.5 w-3.5" /> New project
                </Button>
              }
            />
          </div>
        )}
      </header>
      {projects.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-1 py-24 text-faint-foreground">
          <FolderKanban className="h-8 w-8" />
          <p className="text-sm">No projects yet</p>
        </div>
      ) : (
        <ProjectList
          projects={projects}
          setups={setups}
          statuses={statuses}
          allTeams={teams}
          users={users}
          issueStatusPresets={issueStatusPresets}
          currentUserId={user?.id ?? ""}
        />
      )}
    </div>
  );
}
