import { getCurrentUser } from "@/lib/auth";
import { hasGrant } from "@/lib/policy";
import { ReportsNav } from "@/components/reports/reports-nav";

export default async function ReportsLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  return (
    <div className="flex flex-1 flex-col overflow-hidden print:overflow-visible">
      <ReportsNav canViewMembers={hasGrant(user, "member.read")} />
      <div className="flex-1 overflow-y-auto p-4 print:overflow-visible print:p-0 sm:p-6">{children}</div>
    </div>
  );
}
