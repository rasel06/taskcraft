import { getCurrentUser } from "@/lib/auth";
import { hasGrant } from "@/lib/policy";
import { AccessDenied } from "@/components/shared/access-denied";
import { getMembersReport, getWorkspaceRoles } from "@/lib/data";
import { ReportsMembersTable } from "@/components/reports/reports-members-table";

export default async function MembersReportPage() {
  // Lists bank IDs, so it follows the same permission as the Members page.
  if (!hasGrant(await getCurrentUser(), "member.read")) {
    return <AccessDenied message="You don't have permission to see the members report." />;
  }

  const [members, roles] = await Promise.all([getMembersReport(), getWorkspaceRoles()]);

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-sm font-semibold text-foreground">Members</h1>
      <ReportsMembersTable members={members} roles={roles} />
    </div>
  );
}
