"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Field, FormError } from "@/components/ui/form";
import { changeOwnPassword } from "@/actions/users";

export function ChangePasswordForm() {
  const router = useRouter();
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const lengthError = newPassword && newPassword.length < 8 ? "At least 8 characters" : null;
  const matchError = confirmPassword && confirmPassword !== newPassword ? "Passwords don't match" : null;
  const canSubmit = !!currentPassword && newPassword.length >= 8 && confirmPassword === newPassword;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pending || !canSubmit) return;
    setError(null);
    setPending(true);
    try {
      const result = await changeOwnPassword({ currentPassword, newPassword });
      if (result.error) {
        setError(result.error);
        return;
      }
      toast.success("Password changed - please sign in again");
      router.push("/login");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to change password");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex max-w-sm flex-col gap-4">
      <FormError message={error} />
      <Field label="Current password" htmlFor="current-password" required>
        <Input
          id="current-password"
          type="password"
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
          autoComplete="current-password"
          required
        />
      </Field>
      <Field label="New password" htmlFor="new-password" required error={lengthError} hint="At least 8 characters.">
        <Input
          id="new-password"
          type="password"
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
          autoComplete="new-password"
          minLength={8}
          aria-invalid={!!lengthError || undefined}
          required
        />
      </Field>
      <Field label="Confirm new password" htmlFor="confirm-password" required error={matchError}>
        <Input
          id="confirm-password"
          type="password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          autoComplete="new-password"
          minLength={8}
          aria-invalid={!!matchError || undefined}
          required
        />
      </Field>
      <Button type="submit" variant="primary" className="w-fit" disabled={pending || !canSubmit}>
        {pending ? "Changing..." : "Change password"}
      </Button>
    </form>
  );
}
