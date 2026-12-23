"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Lock, Globe2 } from "lucide-react";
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
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { Field, FormSection, FormError } from "@/components/ui/form";
import { createTeam, updateTeam } from "@/actions/teams";
import { callAction } from "@/lib/action-result";
import { Check, ChevronDown } from "lucide-react";
import { TIMEZONES, TEAM_ICONS, TEAM_COLORS } from "@/lib/constants";
import { TEAM_ICON_MAP } from "@/components/shared/team-icon";
import { cn } from "@/lib/utils";
import type { TeamWithProjects, UserLite } from "@/lib/types";

export function CreateTeamDialog({
  teams,
  users,
  currentUserId,
  team,
  trigger,
}: {
  teams: TeamWithProjects[];
  users: UserLite[];
  currentUserId: string;
  // When set, the dialog edits this team instead of creating a new one.
  team?: TeamWithProjects;
  trigger: React.ReactNode;
}) {
  const isEdit = !!team;
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [pending, setPending] = React.useState(false);
  const [name, setName] = React.useState(team?.name ?? "");
  const [identifier, setIdentifier] = React.useState(team?.identifier ?? "");
  const [timezone, setTimezone] = React.useState(team?.timezone ?? TIMEZONES[5]);
  const [isPrivate, setIsPrivate] = React.useState(team?.isPrivate ?? false);
  const [icon, setIcon] = React.useState<string>(team?.icon ?? TEAM_ICONS[0]);
  const [color, setColor] = React.useState<string>(team?.color ?? TEAM_COLORS[8].key);
  const [leadId, setLeadId] = React.useState<string>(team?.lead?.id ?? currentUserId);
  const [cloneFrom, setCloneFrom] = React.useState<string>("none");
  const [createMore, setCreateMore] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [iconOpen, setIconOpen] = React.useState(false);
  const [colorOpen, setColorOpen] = React.useState(false);
  const nameRef = React.useRef<HTMLInputElement>(null);

  const SelectedIcon = TEAM_ICON_MAP[icon];
  const selectedColor = TEAM_COLORS.find((c) => c.key === color);

  const identifierError =
    identifier && !/^[A-Z0-9]{2,4}$/.test(identifier) ? "2–4 letters or numbers" : null;

  function resetFields() {
    setName("");
    setIdentifier("");
    setError(null);
  }

  function reset() {
    if (isEdit && team) {
      setName(team.name);
      setIdentifier(team.identifier);
      setTimezone(team.timezone);
      setIsPrivate(team.isPrivate);
      setIcon(team.icon);
      setColor(team.color);
      setLeadId(team.lead?.id ?? currentUserId);
      setError(null);
      return;
    }
    resetFields();
    setTimezone(TIMEZONES[5]);
    setIsPrivate(false);
    setIcon(TEAM_ICONS[0]);
    setColor(TEAM_COLORS[8].key);
    setLeadId(currentUserId);
    setCloneFrom("none");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (pending) return;
    setError(null);
    setPending(true);
    try {
      if (isEdit && team) {
        await callAction(updateTeam(team.id, { name, timezone, isPrivate, icon, color, leadId }));
        toast.success(`Team "${name}" updated`);
        setOpen(false);
        router.refresh();
        return;
      }
      const created = await callAction(createTeam({
        name,
        identifier,
        timezone,
        isPrivate,
        icon,
        color,
        leadId,
        cloneFromTeamId: cloneFrom === "none" ? null : cloneFrom,
      }));
      toast.success(`Team "${created.name}" created`);
      if (createMore) {
        resetFields();
        nameRef.current?.focus();
        router.refresh();
      } else {
        setOpen(false);
        reset();
        router.push(`/teams/${created.id}/issues`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to ${isEdit ? "update" : "create"} team`);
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
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="flex max-h-[90vh] w-[calc(100%-1.5rem)] flex-col overflow-hidden">
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <DialogHeader className="shrink-0">
            <DialogTitle>{isEdit ? "Edit team" : "Create team"}</DialogTitle>
            <DialogDescription>Teams group projects and control who can see them.</DialogDescription>
          </DialogHeader>

          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
            <FormError message={error} />

            <FormSection title="Details">
              <div className="flex flex-col gap-3 sm:flex-row">
                <Field label="Team name" htmlFor="team-name" required className="flex-1">
                  <Input
                    id="team-name"
                    ref={nameRef}
                    autoFocus
                    value={name}
                    onChange={(e) => {
                      setName(e.target.value);
                      if (!identifier || identifier === deriveIdentifier(name)) {
                        setIdentifier(deriveIdentifier(e.target.value));
                      }
                    }}
                    placeholder="Frontend"
                    required
                  />
                </Field>
                <Field
                  label="Identifier"
                  htmlFor="team-identifier"
                  required
                  error={isEdit ? null : identifierError}
                  hint={isEdit ? "Can't be changed" : undefined}
                  className="w-full sm:w-28"
                >
                  <Input
                    id="team-identifier"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value.toUpperCase().slice(0, 4))}
                    maxLength={4}
                    placeholder="FRO"
                    aria-invalid={!!identifierError || undefined}
                    disabled={isEdit}
                    required
                  />
                </Field>
              </div>
              <p className="text-[11px] text-faint-foreground">
                The identifier prefixes every issue in the team (e.g. {identifier || "FRO"}-123).
              </p>
            </FormSection>

            <FormSection title="Appearance">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Icon">
                  <Popover open={iconOpen} onOpenChange={setIconOpen}>
                    <PopoverTrigger asChild>
                      <Button type="button" variant="outline" className="w-full justify-between gap-2 font-normal">
                        <span className="flex items-center gap-2">
                          <SelectedIcon className="h-4 w-4" />
                          <span className="truncate">{icon}</span>
                        </span>
                        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] p-2">
                      <div className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto">
                        {TEAM_ICONS.map((iconName) => {
                          const Icon = TEAM_ICON_MAP[iconName];
                          return (
                            <button
                              key={iconName}
                              type="button"
                              onClick={() => {
                                setIcon(iconName);
                                setIconOpen(false);
                              }}
                              title={iconName}
                              className={cn(
                                "flex h-8 w-8 items-center justify-center rounded-md border",
                                icon === iconName
                                  ? selectedColor?.selected
                                  : "border-input text-muted-foreground hover:border-input hover:text-foreground",
                              )}
                            >
                              <Icon className="h-4 w-4" />
                            </button>
                          );
                        })}
                      </div>
                    </PopoverContent>
                  </Popover>
                </Field>
                <Field label="Color">
                  <Popover open={colorOpen} onOpenChange={setColorOpen}>
                    <PopoverTrigger asChild>
                      <Button type="button" variant="outline" className="w-full justify-between gap-2 font-normal">
                        <span className="flex items-center gap-2">
                          <span className={cn("h-4 w-4 rounded-full", selectedColor?.swatch)} />
                          <span className="truncate">{selectedColor?.label ?? "Color"}</span>
                        </span>
                        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="start" className="w-[var(--radix-popover-trigger-width)] p-2">
                      <div className="flex flex-wrap gap-1.5">
                        {TEAM_COLORS.map((c) => (
                          <button
                            key={c.key}
                            type="button"
                            onClick={() => {
                              setColor(c.key);
                              setColorOpen(false);
                            }}
                            title={c.label}
                            className={cn(
                              "flex h-7 w-7 items-center justify-center rounded-full ring-offset-2 ring-offset-background transition-shadow",
                              c.swatch,
                              color === c.key && "ring-2 ring-foreground",
                            )}
                          >
                            {color === c.key && <Check className="h-3.5 w-3.5 text-white" />}
                          </button>
                        ))}
                      </div>
                    </PopoverContent>
                  </Popover>
                </Field>
              </div>
            </FormSection>

            <FormSection title="Setup">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label="Team lead" htmlFor="team-lead">
                  <Select value={leadId} onValueChange={setLeadId} disabled={!!team && !team.canChangeLead}>
                    <SelectTrigger id="team-lead">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {users.map((u) => (
                        <SelectItem key={u.id} value={u.id}>
                          {u.name}
                          {u.id === currentUserId ? " (you)" : ""}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label="Timezone" htmlFor="team-timezone">
                  <Select value={timezone} onValueChange={setTimezone}>
                    <SelectTrigger id="team-timezone">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TIMEZONES.map((tz) => (
                        <SelectItem key={tz} value={tz}>
                          {tz}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              {!isEdit && teams.length > 0 && (
                <Field label="Clone settings from" htmlFor="team-clone" hint="Copies the chosen team's members into the new team.">
                  <Select value={cloneFrom} onValueChange={setCloneFrom}>
                    <SelectTrigger id="team-clone">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Don&apos;t clone</SelectItem>
                      {teams.map((t) => (
                        <SelectItem key={t.id} value={t.id}>
                          {t.name} ({t.identifier})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}
            </FormSection>

            <div className="flex items-start justify-between rounded-md border border-input px-3 py-2.5">
              <div className="flex items-start gap-2">
                {isPrivate ? (
                  <Lock className="mt-0.5 h-4 w-4 text-muted-foreground" />
                ) : (
                  <Globe2 className="mt-0.5 h-4 w-4 text-muted-foreground" />
                )}
                <div>
                  <div className="text-sm text-foreground">{isPrivate ? "Private team" : "Public team"}</div>
                  <div className="text-xs text-muted-foreground">
                    Only members and roles with &quot;View all teams&quot; permission can access this team
                  </div>
                </div>
              </div>
              <Switch checked={isPrivate} onCheckedChange={setIsPrivate} />
            </div>
          </div>

          <DialogFooter className="shrink-0 flex-wrap justify-end gap-y-2">
            {!isEdit && (
              <div className="mr-auto flex items-center gap-2">
                <Switch checked={createMore} onCheckedChange={setCreateMore} id="create-more" />
                <Label htmlFor="create-more" className="cursor-pointer">
                  Create another
                </Label>
              </div>
            )}
            <Button type="submit" variant="primary" disabled={pending || (!isEdit && !!identifierError)}>
              {pending ? (isEdit ? "Saving..." : "Creating...") : isEdit ? "Save changes" : "Create team"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function deriveIdentifier(name: string) {
  return name
    .replace(/[^a-zA-Z ]/g, "")
    .split(" ")
    .filter(Boolean)
    .map((w) => w[0])
    .join("")
    .toUpperCase()
    .slice(0, 4) || name.toUpperCase().slice(0, 3);
}
