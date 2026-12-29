"use client";

import * as React from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { Field, FormError } from "@/components/ui/form";
import { updateProject } from "@/actions/projects";
import { callAction } from "@/lib/action-result";
import type { UserLite } from "@/lib/types";

export function ProjectSettingsForm({
  project,
  leads,
  canManage,
}: {
  project: { id: string; name: string; description: string | null; leadId: string };
  // Who can be chosen as the lead.
  leads: UserLite[];
  canManage: boolean;
}) {
  const [name, setName] = React.useState(project.name);
  const [description, setDescription] = React.useState(project.description ?? "");
  const [leadId, setLeadId] = React.useState(project.leadId);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const nameError = !name.trim() ? "Project name is required" : null;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (pending || !canManage || nameError) return;
    setError(null);
    setPending(true);
    try {
      await callAction(updateProject(project.id, { name, description: description || null, leadId }));
      toast.success("Project settings saved");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={save} className="flex max-w-md flex-col gap-4">
      {!canManage && (
        <p className="text-xs text-faint-foreground">You don&apos;t have permission to edit project settings.</p>
      )}
      <FormError message={error} />
      <Field label="Project name" htmlFor="project-name" required error={canManage ? nameError : null}>
        <Input
          id="project-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-invalid={!!nameError || undefined}
          disabled={!canManage}
        />
      </Field>
      <Field label="Description" htmlFor="project-description">
        <Textarea
          id="project-description"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="What is this project about?"
          disabled={!canManage}
        />
      </Field>
      <Field label="Project lead" htmlFor="project-lead">
        <Select value={leadId} onValueChange={setLeadId} disabled={!canManage}>
          <SelectTrigger id="project-lead">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {leads.map((m) => (
              <SelectItem key={m.id} value={m.id}>
                {m.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
      <Button type="submit" variant="primary" className="w-fit" disabled={pending || !canManage || !!nameError}>
        {pending ? "Saving..." : "Save changes"}
      </Button>
    </form>
  );
}
