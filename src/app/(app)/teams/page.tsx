import { UsersRound, Plus } from "lucide-react";
import { getCurrentUser } from "@/lib/auth";
import { hasGrant } from "@/lib/policy";
import { getVisibleTeams, getAllUsers } from "@/lib/data";
import { TeamList } from "@/components/team/team-list";
import { CreateTeamDialog } from "@/components/team/create-team-dialog";
import { Button } from "@/components/ui/button";

export default async function TeamsPage() {
  const user = await getCurrentUser();
  const [teams, users] = await Promise.all([getVisibleTeams(user), getAllUsers()]);

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <header className="flex items-center gap-2 border-b border-border px-5 py-3">
        <UsersRound className="h-4 w-4 text-muted-foreground" />
        <h1 className="text-sm font-semibold text-foreground">Teams</h1>
        {hasGrant(user, "team.create") && (
          <div className="ml-auto">
            <CreateTeamDialog
              teams={teams}
              users={users}
              currentUserId={user?.id ?? ""}
              trigger={
                <Button variant="primary" size="sm">
                  <Plus className="h-3.5 w-3.5" /> Create team
                </Button>
              }
            />
          </div>
        )}
      </header>
      {teams.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-1 py-24 text-faint-foreground">
          <UsersRound className="h-8 w-8" />
          <p className="text-sm">No teams yet</p>
        </div>
      ) : (
        <TeamList teams={teams} users={users} currentUserId={user?.id ?? ""} />
      )}
    </div>
  );
}
