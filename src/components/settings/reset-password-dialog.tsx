"use client";

import * as React from "react";
import { toast } from "sonner";
import { KeyRound } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FormError } from "@/components/ui/form";
import { resetMemberPassword } from "@/actions/members";
import { callAction } from "@/lib/action-result";

export function ResetPasswordDialog({ userId, name }: { userId: string; name: string }) {
  const [open, setOpen] = React.useState(false);
  const [password, setPassword] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const lengthError = password && password.length < 8 ? "At least 8 characters" : null;
  const canSubmit = password.length >= 8;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pending || !canSubmit) return;
    setError(null);
    setPending(true);
    try {
      await callAction(resetMemberPassword(userId, password));
      toast.success(`Password reset for ${name}`);
      setOpen(false);
      setPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reset password");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setPassword("");
          setError(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <button className="text-muted-foreground hover:text-foreground" title="Reset password">
          <KeyRound className="h-3.5 w-3.5" />
        </button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Reset password</DialogTitle>
            <DialogDescription>
              Sets a temporary password for {name} and signs them out of every device. They choose their own when they next sign in.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4 px-5 py-4">
            <FormError message={error} />
            <Field label="Temporary password" htmlFor="reset-password" required error={lengthError} hint="At least 8 characters.">
              <Input
                id="reset-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                minLength={8}
                aria-invalid={!!lengthError || undefined}
                required
                autoFocus
              />
            </Field>
          </div>
          <DialogFooter className="justify-end">
            <Button type="submit" variant="primary" disabled={pending || !canSubmit}>
              {pending ? "Resetting..." : "Reset password"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
