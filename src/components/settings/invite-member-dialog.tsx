"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { UserPlus } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Field, FormSection, FormError } from "@/components/ui/form";
import { createMember } from "@/actions/members";
import { callAction } from "@/lib/action-result";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function InviteMemberDialog({ roles }: { roles: { id: string; name: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [bankId, setBankId] = React.useState("");
  const [fileNumber, setFileNumber] = React.useState("");
  const [mobile, setMobile] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [roleId, setRoleId] = React.useState<string>(roles.find((r) => r.name === "Member")?.id ?? roles[0]?.id ?? "");
  const [pending, setPending] = React.useState(false);
  const [createMore, setCreateMore] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const nameRef = React.useRef<HTMLInputElement>(null);

  const emailError = email && !EMAIL_RE.test(email.trim()) ? "Enter a valid email address" : null;
  const passwordError = password && password.length < 8 ? "At least 8 characters" : null;

  function resetFields() {
    setName("");
    setEmail("");
    setBankId("");
    setFileNumber("");
    setMobile("");
    setPassword("");
    setError(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pending) return;
    setError(null);
    setPending(true);
    try {
      await callAction(createMember({ name, email, bankId, fileNumber, mobile, password, roleId: roleId || null }));
      toast.success(`${name} added to the workspace`);
      router.refresh();
      if (createMore) {
        resetFields();
        nameRef.current?.focus();
      } else {
        setOpen(false);
        resetFields();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to invite member");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) resetFields();
      }}
    >
      <DialogTrigger asChild>
        <Button variant="primary" size="sm">
          <UserPlus className="h-3.5 w-3.5" /> Add member
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Add member</DialogTitle>
            <DialogDescription>Create an account and set the person&apos;s initial access.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4 px-5 py-4">
            <FormError message={error} />

            <FormSection title="Identity">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Full name" htmlFor="member-name" required>
                  <Input id="member-name" ref={nameRef} value={name} onChange={(e) => setName(e.target.value)} placeholder="Jane Doe" required autoFocus />
                </Field>
                <Field label="Email" htmlFor="member-email" required error={emailError}>
                  <Input id="member-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="jane@company.com" aria-invalid={!!emailError || undefined} required />
                </Field>
              </div>
            </FormSection>

            <FormSection title="Bank records">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label="Bank ID" htmlFor="member-bankid" required>
                  <Input id="member-bankid" value={bankId} onChange={(e) => setBankId(e.target.value)} required />
                </Field>
                <Field label="File number" htmlFor="member-filenumber" required>
                  <Input id="member-filenumber" value={fileNumber} onChange={(e) => setFileNumber(e.target.value)} required />
                </Field>
                <Field label="Mobile" htmlFor="member-mobile" required>
                  <Input id="member-mobile" type="tel" value={mobile} onChange={(e) => setMobile(e.target.value)} placeholder="01XXXXXXXXX" required />
                </Field>
              </div>
            </FormSection>

            <FormSection title="Access">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field
                  label="Initial password"
                  htmlFor="member-password"
                  required
                  error={passwordError}
                  hint="At least 8 characters. They choose their own when they first sign in."
                >
                  <Input
                    id="member-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="new-password"
                    minLength={8}
                    aria-invalid={!!passwordError || undefined}
                    required
                  />
                </Field>
                <Field label="Role" htmlFor="member-role" hint="Workspace-wide permissions.">
                  <Select value={roleId} onValueChange={setRoleId}>
                    <SelectTrigger id="member-role">
                      <SelectValue placeholder="No role" />
                    </SelectTrigger>
                    <SelectContent>
                      {roles.map((r) => (
                        <SelectItem key={r.id} value={r.id}>
                          {r.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>
            </FormSection>
          </div>
          <DialogFooter>
            <div className="flex items-center gap-2">
              <Switch checked={createMore} onCheckedChange={setCreateMore} id="create-more" />
              <Label htmlFor="create-more" className="cursor-pointer">
                Add another
              </Label>
            </div>
            <Button type="submit" variant="primary" disabled={pending || !!emailError || !!passwordError}>
              {pending ? "Adding..." : "Add member"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
