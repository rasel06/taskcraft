import { ResponseLimits } from "@/components/settings/issue-options";
import { getCurrentUser } from "@/lib/auth";
import { getResponseLimits } from "@/lib/data";
import { hasGrant } from "@/lib/policy";

export default async function IssueSlasPage() {
  const [user, limits] = await Promise.all([getCurrentUser(), getResponseLimits()]);
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-sm font-semibold text-foreground">SLAs</h1>
      <p className="max-w-xl text-sm text-muted-foreground">
        How long an open issue may go without a change or comment. After that it is marked on boards and lists. Nights, weekends and holidays count too.
      </p>
      <ResponseLimits limits={limits} canEdit={hasGrant(user, "response_limit.update")} />
    </div>
  );
}
