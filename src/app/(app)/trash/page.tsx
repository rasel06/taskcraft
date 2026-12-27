import { Trash2 } from "lucide-react";
import { AccessDenied } from "@/components/shared/access-denied";
import { TrashTable } from "@/components/trash/trash-table";
import { getCurrentUser } from "@/lib/auth";
import { hasGrant, trashWhere } from "@/lib/policy";
import { prisma } from "@/lib/prisma";
import { TRASH_DAYS } from "@/lib/trash-days";

export default async function TrashPage() {
  const user = await getCurrentUser();
  const allowed = hasGrant(user, "issue.delete");
  const issues = allowed
    ? await prisma.trashedIssue.findMany({
        where: trashWhere(user),
        orderBy: { deletedAt: "desc" },
        select: { id: true, title: true, deletedAt: true, deletedByName: true, project: { select: { name: true } } },
      })
    : [];

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <header className="flex items-center gap-2 border-b border-border px-5 py-3">
        <Trash2 className="h-4 w-4 text-muted-foreground" />
        <h1 className="text-sm font-semibold text-foreground">Trash</h1>
      </header>
      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        {allowed ? (
          <div className="flex flex-col gap-4">
            <p className="text-xs text-muted-foreground">Deleted issues stay here for {TRASH_DAYS} days. After that they are gone for good.</p>
            <TrashTable
              issues={issues.map((i) => ({
                id: i.id,
                title: i.title,
                projectName: i.project.name,
                deletedBy: i.deletedByName,
                deletedAt: i.deletedAt.toISOString(),
              }))}
            />
          </div>
        ) : (
          <AccessDenied message="You don't have permission to see deleted issues." />
        )}
      </div>
    </div>
  );
}
