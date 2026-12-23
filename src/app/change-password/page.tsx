import { redirect } from "next/navigation";
import { ChangePasswordForm } from "@/components/settings/change-password-form";
import { Button } from "@/components/ui/button";
import { logout } from "@/actions/auth";
import { getSessionUser } from "@/lib/auth";

// Where src/proxy.ts sends anyone who has to choose a new password first.
export default async function ChangePasswordPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 py-12">
      <div className="flex w-full max-w-sm flex-col gap-6">
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-semibold text-foreground">Choose a new password</h1>
          <p className="text-sm text-muted-foreground">
            Your current password was set by someone else or is easy to guess. Pick one only you know to continue. You&apos;ll then sign in with it.
          </p>
          <p className="text-sm text-muted-foreground">
            Signed in as <span className="text-foreground">{user.email}</span>
          </p>
        </div>
        <ChangePasswordForm />
        <form action={logout}>
          <Button type="submit" variant="ghost" size="sm">
            Sign out
          </Button>
        </form>
      </div>
    </main>
  );
}
