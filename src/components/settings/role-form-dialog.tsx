"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus, Pencil } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Field, FormSection, FormError } from "@/components/ui/form";
import { createRole, updateRole } from "@/actions/roles";
import { PERMISSIONS, type PermissionKey } from "@/lib/permissions";

interface RoleLite {
  id: string;
  name: string;
  permissions: string;
}

export function RoleFormDialog({ role }: { role?: RoleLite }) {
  const router = useRouter();
  const isEdit = !!role;
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState(role?.name ?? "");
  const [permissions, setPermissions] = React.useState<PermissionKey[]>(
    role ? (PERMISSIONS.map((p) => p.key).filter((key) => role.permissions.split(",").includes(key))) : [],
  );
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  function reset() {
    setName(role?.name ?? "");
    setPermissions(role ? (PERMISSIONS.map((p) => p.key).filter((key) => role.permissions.split(",").includes(key))) : []);
    setError(null);
  }

  function toggle(key: PermissionKey) {
    setPermissions((prev) => (prev.includes(key) ? prev.filter((p) => p !== key) : [...prev, key]));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pending) return;
    setError(null);
    setPending(true);
    try {
      if (isEdit) {
        await updateRole(role.id, { name, permissions });
        toast.success("Role updated");
      } else {
        await createRole({ name, permissions });
        toast.success("Role created");
      }
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save role");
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
        {isEdit ? (
          <button className="text-muted-foreground hover:text-foreground" title="Edit role">
            <Pencil className="h-3.5 w-3.5" />
          </button>
        ) : (
          <Button variant="primary" size="sm">
            <Plus className="h-3.5 w-3.5" /> New role
          </Button>
        )}
      </DialogTrigger>
      <DialogContent size="lg" className="flex max-h-[90vh] w-[calc(100%-1.5rem)] flex-col overflow-hidden">
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <DialogHeader className="shrink-0">
            <DialogTitle>{isEdit ? "Edit role" : "New role"}</DialogTitle>
          </DialogHeader>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
            <FormError message={error} />
            <Field label="Role name" htmlFor="role-name" required>
              <Input id="role-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Manager" required />
            </Field>
            <FormSection
              title="Permissions"
              description={`${permissions.length} of ${PERMISSIONS.length} selected`}
            >
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {PERMISSIONS.map((p) => (
                  <label
                    key={p.key}
                    htmlFor={`perm-${p.key}`}
                    className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-border px-3 py-2.5 hover:bg-muted/40"
                  >
                    <div>
                      <div className="text-sm text-foreground">{p.label}</div>
                      <div className="text-xs text-muted-foreground">{p.description}</div>
                    </div>
                    <Switch id={`perm-${p.key}`} checked={permissions.includes(p.key)} onCheckedChange={() => toggle(p.key)} />
                  </label>
                ))}
              </div>
            </FormSection>
          </div>
          <DialogFooter className="shrink-0 justify-end">
            <Button type="submit" variant="primary" disabled={pending}>
              {pending ? "Saving..." : isEdit ? "Save changes" : "Create role"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
