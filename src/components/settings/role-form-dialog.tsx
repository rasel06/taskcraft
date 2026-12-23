"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Plus, Pencil } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FormSection, FormError } from "@/components/ui/form";
import { PermissionEditor } from "@/components/settings/permission-editor";
import { createRole, updateRole } from "@/actions/roles";
import { callAction } from "@/lib/action-result";
import { PRESET_DESCRIPTIONS, matchingPreset } from "@/lib/grant-labels";
import { MEMBER_GRANTS, PRESETS, coversGrants, serializeGrants, withRequiredReads, type Grants } from "@/lib/grants";
import { cn } from "@/lib/utils";

interface RoleLite {
  id: string;
  name: string;
  grants: Grants;
  memberCount: number;
}

// `held` is what the signed-in user may do: nobody can give out more than that.
export function RoleFormDialog({ role, held }: { role?: RoleLite; held: Grants }) {
  const router = useRouter();
  const isEdit = !!role;
  const initial = withRequiredReads(role?.grants ?? (coversGrants(held, MEMBER_GRANTS) ? MEMBER_GRANTS : {}));
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState(role?.name ?? "");
  const [grants, setGrants] = React.useState<Grants>(initial);
  const [pending, setPending] = React.useState(false);
  const [confirmingClose, setConfirmingClose] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const preset = matchingPreset(grants);
  const dirty = name.trim() !== (role?.name ?? "") || serializeGrants(grants) !== serializeGrants(initial);

  function changeOpen(next: boolean) {
    if (next) {
      setName(role?.name ?? "");
      setGrants(initial);
      setError(null);
    } else if (pending) {
      return;
    } else if (dirty && !confirmingClose) {
      setConfirmingClose(true);
      return;
    }
    setConfirmingClose(false);
    setOpen(next);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pending || !dirty) return;
    setError(null);
    setPending(true);
    try {
      if (isEdit) {
        await callAction(updateRole(role.id, { name, permissions: grants }));
        toast.success("Role updated");
      } else {
        await callAction(createRole({ name, permissions: grants }));
        toast.success("Role created");
      }
      setConfirmingClose(false);
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save role");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger asChild>
        {isEdit ? (
          <Button variant="outline" size="sm" aria-label={`Edit ${role.name}`}>
            <Pencil className="h-3.5 w-3.5" /> Edit
          </Button>
        ) : (
          <Button variant="primary" size="sm">
            <Plus className="h-3.5 w-3.5" /> New role
          </Button>
        )}
      </DialogTrigger>
      <DialogContent size="lg" className="flex max-h-[90vh] w-[calc(100%-1.5rem)] flex-col overflow-hidden">
        <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
          <DialogHeader className="shrink-0 pr-12">
            <DialogTitle>{isEdit ? `Edit ${role.name}` : "New role"}</DialogTitle>
            <DialogDescription>
              {!isEdit
                ? "Name it, start from the closest preset, then adjust what you need."
                : role.memberCount > 0
                  ? `Changes apply right away to the ${role.memberCount === 1 ? "1 person" : `${role.memberCount} people`} with this role.`
                  : "Nobody has this role yet."}
            </DialogDescription>
          </DialogHeader>
          {/* relative: keeps the visually hidden inputs inside this scroll area, so focusing one can't scroll the dialog itself. */}
          <div className="relative flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 py-4">
            <Field label="Role name" htmlFor="role-name" required>
              <Input id="role-name" autoFocus={!isEdit} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Team manager" required />
            </Field>
            <FormSection title="Start from a preset">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {PRESETS.map((p) => {
                  const selected = preset === p.name;
                  const allowed = coversGrants(held, p.grants);
                  return (
                    <button
                      key={p.name}
                      type="button"
                      aria-pressed={selected}
                      disabled={!allowed}
                      title={allowed ? undefined : "This preset allows more than your own role does"}
                      onClick={() => setGrants(p.grants)}
                      className={cn(
                        "flex items-start gap-2 rounded-md border border-border px-3 py-2 text-left outline-none hover:bg-muted/40 focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
                        selected && "border-primary bg-primary-soft-bg hover:bg-primary-soft-bg",
                      )}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-foreground">{p.name}</span>
                        <span className="block text-xs text-muted-foreground">{PRESET_DESCRIPTIONS[p.name]}</span>
                      </span>
                      {selected && <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary-soft-text" />}
                    </button>
                  );
                })}
              </div>
              {!preset && <p className="text-xs text-muted-foreground">Custom permissions. Choosing a preset replaces them.</p>}
            </FormSection>
            <FormSection title="Permissions" description="Open a row to change it.">
              <PermissionEditor value={grants} held={held} onChange={setGrants} />
            </FormSection>
          </div>
          <div className="shrink-0">
            {error && (
              <div className="px-5 pb-3">
                <FormError message={error} />
              </div>
            )}
            {confirmingClose ? (
              <DialogFooter role="alert">
                <span className="text-sm text-foreground">Discard your changes?</span>
                <span className="flex gap-2">
                  <Button type="button" variant="outline" autoFocus onClick={() => setConfirmingClose(false)}>
                    Keep editing
                  </Button>
                  <Button type="button" variant="destructive" onClick={() => changeOpen(false)}>
                    Discard
                  </Button>
                </span>
              </DialogFooter>
            ) : (
              <DialogFooter className="justify-end">
                <Button type="button" variant="outline" disabled={pending} onClick={() => changeOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" variant="primary" disabled={pending || !name.trim() || !dirty}>
                  {pending ? "Saving..." : isEdit ? "Save changes" : "Create role"}
                </Button>
              </DialogFooter>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
