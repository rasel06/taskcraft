import { TemplateManager } from "@/components/settings/issue-options";
import { getCurrentUser } from "@/lib/auth";
import { getIssueOptions } from "@/lib/data";
import { statusAccess } from "@/lib/policy";

export default async function IssueTemplatesPage() {
  const [user, { templates }] = await Promise.all([getCurrentUser(), getIssueOptions()]);
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-sm font-semibold text-foreground">Issue Templates</h1>
      <p className="max-w-xl text-sm text-muted-foreground">Anyone creating an issue can start from one of these, and change everything it fills in.</p>
      <TemplateManager templates={templates} access={statusAccess(user, "issue_template")} />
    </div>
  );
}
