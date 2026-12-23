"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Pencil } from "lucide-react";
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
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Field, FormSection, FormError } from "@/components/ui/form";
import { updateMember } from "@/actions/members";
import { callAction } from "@/lib/action-result";
import type { MemberDetail } from "@/lib/types";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function EditMemberDialog({
  member,
  roles,
}: {
  member: MemberDetail;
  roles: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState(member.name);
  const [email, setEmail] = React.useState(member.email);
  const [bankId, setBankId] = React.useState(member.bankId ?? "");
  const [fileNumber, setFileNumber] = React.useState(member.fileNumber ?? "");
  const [mobile, setMobile] = React.useState(member.mobile ?? "");
  const [roleId, setRoleId] = React.useState(member.role?.id ?? "");
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const emailError = email && !EMAIL_RE.test(email.trim()) ? "Enter a valid email address" : null;

  function reset() {
    setName(member.name);
    setEmail(member.email);
    setBankId(member.bankId ?? "");
    setFileNumber(member.fileNumber ?? "");
    setMobile(member.mobile ?? "");
    setRoleId(member.role?.id ?? "");
    setError(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pending) return;
    setError(null);
    setPending(true);
    try {
      await callAction(updateMember(member.id, { name, email, bankId, fileNumber, mobile, roleId: roleId || null }));
      toast.success("Member updated");
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update member");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <button className="text-muted-foreground hover:text-foreground" title="Edit member">
          <Pencil className="h-3.5 w-3.5" />
        </button>
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>Edit member</DialogTitle>
            <DialogDescription>Update {member.name}&apos;s details and role.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4 px-5 py-4">
            <FormError message={error} />

            <FormSection title="Identity">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Full name" htmlFor="edit-name" required>
                  <Input id="edit-name" value={name} onChange={(e) => setName(e.target.value)} required autoFocus />
                </Field>
                <Field label="Email" htmlFor="edit-email" required error={emailError}>
                  <Input id="edit-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={!!emailError || undefined} required />
                </Field>
              </div>
            </FormSection>

            <FormSection title="Bank records">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label="Bank ID" htmlFor="edit-bankid" required>
                  <Input id="edit-bankid" value={bankId} onChange={(e) => setBankId(e.target.value)} required />
                </Field>
                <Field label="File number" htmlFor="edit-filenumber" required>
                  <Input id="edit-filenumber" value={fileNumber} onChange={(e) => setFileNumber(e.target.value)} required />
                </Field>
                <Field label="Mobile" htmlFor="edit-mobile" required>
                  <Input id="edit-mobile" type="tel" value={mobile} onChange={(e) => setMobile(e.target.value)} required />
                </Field>
              </div>
            </FormSection>

            <FormSection title="Access">
              <Field label="Role" htmlFor="edit-role" className="sm:max-w-xs">
                <Select value={roleId} onValueChange={setRoleId}>
                  <SelectTrigger id="edit-role">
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
            </FormSection>
          </div>
          <DialogFooter className="justify-end">
            <Button type="submit" variant="primary" disabled={pending || !!emailError}>
              {pending ? "Saving..." : "Save changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
