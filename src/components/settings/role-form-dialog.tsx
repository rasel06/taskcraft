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
import { Field, FormSection, FormError } from "@/components/ui/form";
import { PermissionMatrix } from "@/components/settings/permission-matrix";
import { createRole, updateRole } from "@/actions/roles";
import { matchingPreset } from "@/lib/grant-labels";
import { MEMBER_GRANTS, PRESETS, coversGrants, withRequiredReads, type Grants } from "@/lib/grants";

interface RoleLite {
  id: string;
  name: string;
  grants: Grants;
}

// `held` is what the signed-in user may do: nobody can give out more than that.
export function RoleFormDialog({ role, held }: { role?: RoleLite; held: Grants }) {
  const router = useRouter();
  const isEdit = !!role;
  const initial = () => withRequiredReads(role?.grants ?? (coversGrants(held, MEMBER_GRANTS) ? MEMBER_GRANTS : {}));
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState(role?.name ?? "");
  const [grants, setGrants] = React.useState<Grants>(initial);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const preset = matchingPreset(grants);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pending) return;
    setError(null);
    setPending(true);
    try {
      if (isEdit) {
        await updateRole(role.id, { name, permissions: grants });
        toast.success("Role updated");
      } else {
        await createRole({ name, permissions: grants });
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
        if (next) {
          setName(role?.name ?? "");
          setGrants(initial());
          setError(null);
        }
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
      <DialogContent size="xl" className="flex max-h-[90vh] w-[calc(100%-1.5rem)] flex-col overflow-hidden">
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <DialogHeader className="shrink-0">
            <DialogTitle>{isEdit ? "Edit role" : "New role"}</DialogTitle>
          </DialogHeader>
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
            <FormError message={error} />
            <Field label="Role name" htmlFor="role-name" required>
              <Input id="role-name" autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Team manager" required />
            </Field>
            <FormSection
              title="Permissions"
              description="Member means any member of the record's team, and All means the whole workspace. Read is adjusted automatically, because people can only act on what they can see."
            >
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Start from a preset">
                <span className="text-xs text-muted-foreground">Start from</span>
                {PRESETS.map((p) => (
                  <Button
                    key={p.name}
                    type="button"
                    size="sm"
                    variant={preset === p.name ? "secondary" : "outline"}
                    aria-pressed={preset === p.name}
                    disabled={!coversGrants(held, p.grants)}
                    onClick={() => setGrants(p.grants)}
                  >
                    {p.name}
                  </Button>
                ))}
              </div>
              <PermissionMatrix value={grants} held={held} onChange={setGrants} />
            </FormSection>
          </div>
          <DialogFooter className="shrink-0 justify-end">
            <Button type="submit" variant="primary" disabled={pending || !name.trim()}>
              {pending ? "Saving..." : isEdit ? "Save changes" : "Create role"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
