import { LabelManager } from "@/components/settings/issue-options";
import { getCurrentUser } from "@/lib/auth";
import { getIssueOptions, getLabelUsage } from "@/lib/data";
import { statusAccess } from "@/lib/policy";

export default async function IssueLabelsPage() {
  const [user, { labels }, usage] = await Promise.all([getCurrentUser(), getIssueOptions(), getLabelUsage()]);
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-sm font-semibold text-foreground">Issue Labels</h1>
      <p className="max-w-xl text-sm text-muted-foreground">Offered to everyone when labeling an issue. Boards can be filtered by label.</p>
      <LabelManager labels={labels} usage={usage} access={statusAccess(user, "issue_label")} />
    </div>
  );
}
