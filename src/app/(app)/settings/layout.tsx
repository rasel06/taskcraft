import { getCurrentUser } from "@/lib/auth";
import { hasGrant } from "@/lib/policy";
import { SettingsNav } from "@/components/settings/settings-nav";

export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  return (
    <div className="flex flex-1 flex-col overflow-hidden md:flex-row">
      <SettingsNav canViewRoles={hasGrant(user, "role.read")} />
      <div className="flex-1 overflow-y-auto p-4 md:p-6">{children}</div>
    </div>
  );
}
