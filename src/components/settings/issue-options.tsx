"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  createLabel, createTemplate, deleteLabel, deleteTemplate, setResponseLimit, updateLabel, updateTemplate,
} from "@/actions/issue-options";
import { LabelChips, LabelPicker } from "@/components/issue/labels";
import { ColorPicker } from "@/components/settings/color-picker";
import { PriorityIcon } from "@/components/shared/priority-icon";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { FormError, RequiredMark } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { callAction } from "@/lib/action-result";
import { PRIORITIES } from "@/lib/constants";
import { MAX_LABEL_LENGTH, parseLabels, type IssueLabelDef, type IssueTemplateDef } from "@/lib/labels";
import type { StatusAccess } from "@/lib/policy";
import { PROJECT_STATUS_COLORS } from "@/lib/project-status";

const issueCount = (n: number) => `${n} issue${n === 1 ? "" : "s"}`;

// A dialog around a form or question: opens fresh, saves, reports problems inside.
function ActionDialog({
  trigger, title, description, submit, busy, destructive, run, done, onOpen, children,
}: {
  trigger: React.ReactNode;
  title: string;
  description?: string;
  submit: string;
  busy: string;
  destructive?: boolean;
  run: () => Promise<unknown>;
  done: string;
  onOpen?: () => void;
  children?: React.ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      await run();
      toast.success(done);
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setError(null);
          onOpen?.();
        }
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent {...(!description && { "aria-describedby": undefined })} className="max-h-[85vh] overflow-y-auto">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
          {(children || error) && (
            <div className="flex flex-col gap-4 px-5 py-4">
              <FormError message={error} />
              {children}
            </div>
          )}
          <DialogFooter className="justify-end">
            <Button type="submit" variant={destructive ? "destructive" : "primary"} disabled={pending}>
              {pending ? busy : submit}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const iconButton = (action: "Edit" | "Delete", name: string) => (
  <Button variant="ghost" size="sm" title={action} aria-label={`${action} ${name}`} className={action === "Delete" ? "hover:text-red-500" : undefined}>
    {action === "Edit" ? <Pencil className="h-3.5 w-3.5" /> : <Trash2 className="h-3.5 w-3.5" />}
  </Button>
);

const newButton = (text: string) => (
  <Button variant="primary" size="sm">
    <Plus className="h-3.5 w-3.5" /> {text}
  </Button>
);

const Empty = ({ children }: { children: React.ReactNode }) => (
  <p className="rounded-md border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground">{children}</p>
);

function LabelDialog({ label, trigger }: { label?: IssueLabelDef; trigger: React.ReactNode }) {
  const [name, setName] = React.useState("");
  const [color, setColor] = React.useState(PROJECT_STATUS_COLORS[2]);
  return (
    <ActionDialog
      trigger={trigger}
      title={label ? "Edit label" : "New label"}
      submit={label ? "Save changes" : "Create label"}
      busy="Saving..."
      done={label ? "Label updated" : "Label created"}
      onOpen={() => {
        setName(label?.name ?? "");
        setColor(label?.color ?? PROJECT_STATUS_COLORS[2]);
      }}
      run={() => (label ? callAction(updateLabel(label.id, { name, color })) : callAction(createLabel({ name, color })))}
    >
      <div className="space-y-1.5">
        <Label htmlFor="label-name">
          Name <RequiredMark />
        </Label>
        <Input id="label-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={MAX_LABEL_LENGTH} placeholder="e.g. bug" required autoFocus />
        {label && <p className="text-xs text-muted-foreground">A new name also changes on the issues that have this label.</p>}
      </div>
      <div className="space-y-1.5">
        <Label>Color</Label>
        <ColorPicker value={color} onChange={setColor} />
      </div>
    </ActionDialog>
  );
}

export function LabelManager({ labels, usage, access }: { labels: IssueLabelDef[]; usage: Record<string, number>; access: StatusAccess }) {
  return (
    <div className="flex max-w-xl flex-col gap-3">
      {access.create && (
        <div>
          <LabelDialog trigger={newButton("New label")} />
        </div>
      )}
      {labels.length === 0 ? (
        <Empty>No shared labels yet. People can still type their own on an issue.</Empty>
      ) : (
        <ul className="rounded-md border border-border">
          {labels.map((label) => (
            <li key={label.id} className="flex min-h-11 items-center gap-3 border-b border-border px-3 py-1.5 text-sm last:border-b-0">
              <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: label.color }} />
              <span className="min-w-0 flex-1 truncate text-foreground">{label.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{issueCount(usage[label.name] ?? 0)}</span>
              {access.update && <LabelDialog label={label} trigger={iconButton("Edit", label.name)} />}
              {access.delete && (
                <ActionDialog
                  trigger={iconButton("Delete", label.name)}
                  title={`Delete ${label.name}?`}
                  description={
                    usage[label.name]
                      ? `It won't be offered any more. ${issueCount(usage[label.name])} keep${usage[label.name] === 1 ? "s" : ""} it, without its color.`
                      : "No issue has this label."
                  }
                  submit="Delete label"
                  busy="Deleting..."
                  destructive
                  done="Label deleted"
                  run={() => callAction(deleteLabel(label.id))}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const BLANK = { name: "", title: "", description: "", priority: PRIORITIES[0] as string, labels: [] as string[] };

function TemplateDialog({ template, trigger }: { template?: IssueTemplateDef; trigger: React.ReactNode }) {
  const [form, setForm] = React.useState(BLANK);
  const set = (change: Partial<typeof BLANK>) => setForm((prev) => ({ ...prev, ...change }));
  return (
    <ActionDialog
      trigger={trigger}
      title={template ? "Edit template" : "New template"}
      submit={template ? "Save changes" : "Create template"}
      busy="Saving..."
      done={template ? "Template updated" : "Template created"}
      onOpen={() =>
        setForm(
          template
            ? {
                name: template.name,
                title: template.title,
                description: template.description,
                priority: template.priority,
                labels: parseLabels(template.labels),
              }
            : BLANK,
        )
      }
      run={() => (template ? callAction(updateTemplate(template.id, form)) : callAction(createTemplate(form)))}
    >
      <div className="space-y-1.5">
        <Label htmlFor="template-name">
          Template name <RequiredMark />
        </Label>
        <Input id="template-name" value={form.name} onChange={(e) => set({ name: e.target.value })} maxLength={60} placeholder="e.g. Bug report" required autoFocus />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="template-title">Issue title starts with</Label>
        <Input id="template-title" value={form.title} onChange={(e) => set({ title: e.target.value })} placeholder="e.g. Bug:" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="template-description">Issue description</Label>
        <Textarea
          id="template-description"
          value={form.description}
          onChange={(e) => set({ description: e.target.value })}
          placeholder={"What happened?\nWhat did you expect?"}
          className="min-h-32 text-sm"
        />
      </div>
      <div className="space-y-1.5">
        <Label>Priority</Label>
        <Select value={form.priority} onValueChange={(priority) => set({ priority })}>
          <SelectTrigger aria-label="Priority" className="h-8 w-48 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {PRIORITIES.map((p) => (
              <SelectItem key={p} value={p} icon={<PriorityIcon priority={p} />}>
                {p}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label>Labels</Label>
        <div className="flex flex-wrap items-center gap-1.5">
          <LabelChips labels={form.labels.join(",")} />
          <LabelPicker value={form.labels} onChange={(labels) => set({ labels })} />
        </div>
      </div>
    </ActionDialog>
  );
}

export function TemplateManager({ templates, access }: { templates: IssueTemplateDef[]; access: StatusAccess }) {
  return (
    <div className="flex max-w-xl flex-col gap-3">
      {access.create && (
        <div>
          <TemplateDialog trigger={newButton("New template")} />
        </div>
      )}
      {templates.length === 0 ? (
        <Empty>No templates yet.</Empty>
      ) : (
        <ul className="rounded-md border border-border">
          {templates.map((template) => (
            <li key={template.id} className="flex items-start gap-3 border-b border-border px-3 py-2.5 last:border-b-0">
              <PriorityIcon priority={template.priority} className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="truncate text-sm text-foreground">{template.name}</span>
                {(template.title || template.description) && (
                  <span className="line-clamp-2 break-words text-xs text-muted-foreground">{[template.title, template.description].filter(Boolean).join(" · ")}</span>
                )}
                <LabelChips labels={template.labels} />
              </div>
              {access.update && <TemplateDialog template={template} trigger={iconButton("Edit", template.name)} />}
              {access.delete && (
                <ActionDialog
                  trigger={iconButton("Delete", template.name)}
                  title={`Delete ${template.name}?`}
                  description="Issues made from it stay as they are."
                  submit="Delete template"
                  busy="Deleting..."
                  destructive
                  done="Template deleted"
                  run={() => callAction(deleteTemplate(template.id))}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const LIMITS = [4, 8, 12, 24, 48, 72, 168, 336, 720];
const limitText = (hours: number) => (hours < 48 ? `${hours} hour${hours === 1 ? "" : "s"}` : hours % 24 === 0 ? `${hours / 24} days` : `${hours} hours`);

export function ResponseLimits({ limits, canEdit }: { limits: Record<string, number>; canEdit: boolean }) {
  const router = useRouter();
  const [values, setValues] = React.useState(limits);

  async function change(priority: string, value: string) {
    const hours = value === "off" ? null : Number(value);
    const previous = values;
    setValues({ ...values, [priority]: hours ?? 0 });
    try {
      await callAction(setResponseLimit(priority, hours));
      router.refresh();
    } catch (err) {
      setValues(previous);
      toast.error(err instanceof Error ? err.message : "Failed to save the limit");
    }
  }

  return (
    <ul className="max-w-xl rounded-md border border-border">
      {[...PRIORITIES].reverse().map((priority) => {
        const current = values[priority] || null;
        const options = current && !LIMITS.includes(current) ? [...LIMITS, current].sort((a, b) => a - b) : LIMITS;
        return (
          <li key={priority} className="flex items-center gap-2 border-b border-border px-3 py-2 text-sm last:border-b-0">
            <PriorityIcon priority={priority} />
            <span className="flex-1 text-foreground">{priority}</span>
            <Select value={current ? String(current) : "off"} onValueChange={(v) => change(priority, v)} disabled={!canEdit}>
              <SelectTrigger aria-label={`Limit for ${priority}`} className="h-8 w-36 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="off">No limit</SelectItem>
                {options.map((hours) => (
                  <SelectItem key={hours} value={String(hours)}>
                    {limitText(hours)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </li>
        );
      })}
    </ul>
  );
}
