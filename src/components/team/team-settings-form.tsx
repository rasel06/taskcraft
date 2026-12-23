"use client";

import * as React from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { updateTeam } from "@/actions/teams";
import { callAction } from "@/lib/action-result";
import { TIMEZONES, TEAM_ICONS, TEAM_COLORS } from "@/lib/constants";
import { TEAM_ICON_MAP } from "@/components/shared/team-icon";
import { cn } from "@/lib/utils";
import type { UserLite } from "@/lib/types";

export function TeamSettingsForm({
  team,
  allUsers,
  canManage,
  canChangeLead,
}: {
  team: {
    id: string;
    name: string;
    identifier: string;
    timezone: string;
    leadId: string | null;
    icon: string;
    color: string;
  };
  allUsers: UserLite[];
  canManage: boolean;
  canChangeLead: boolean;
}) {
  const [name, setName] = React.useState(team.name);
  const [timezone, setTimezone] = React.useState(team.timezone);
  const [leadId, setLeadId] = React.useState(team.leadId ?? "");
  const [icon, setIcon] = React.useState(team.icon);
  const [color, setColor] = React.useState(team.color);
  const [pending, setPending] = React.useState(false);

  async function save() {
    setPending(true);
    try {
      await callAction(updateTeam(team.id, { name, timezone, leadId: leadId || undefined, icon, color }));
      toast.success("Team settings saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex max-w-md flex-col gap-4">
      {!canManage && (
        <p className="text-xs text-faint-foreground">You don&apos;t have permission to edit team settings.</p>
      )}
      <div className="space-y-1.5">
        <Label>Team name</Label>
        <Input value={name} onChange={(e) => setName(e.target.value)} disabled={!canManage} />
      </div>
      <div className="space-y-1.5">
        <Label>Identifier</Label>
        <Input value={team.identifier} disabled className="opacity-60" />
      </div>
      <div className="space-y-1.5">
        <Label>Icon</Label>
        <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
          {TEAM_ICONS.map((iconName) => {
            const Icon = TEAM_ICON_MAP[iconName];
            const selectedClass = TEAM_COLORS.find((c) => c.key === color)?.selected;
            return (
              <button
                key={iconName}
                type="button"
                disabled={!canManage}
                onClick={() => setIcon(iconName)}
                title={iconName}
                className={cn(
                  "flex h-8 w-8 items-center justify-center rounded-md border",
                  icon === iconName
                    ? selectedClass
                    : "border-input text-muted-foreground hover:border-input hover:text-foreground",
                )}
              >
                <Icon className="h-4 w-4" />
              </button>
            );
          })}
        </div>
      </div>
      <div className="space-y-1.5">
        <Label>Color</Label>
        <div className="flex flex-wrap gap-1.5">
          {TEAM_COLORS.map((c) => (
            <button
              key={c.key}
              type="button"
              disabled={!canManage}
              onClick={() => setColor(c.key)}
              title={c.label}
              className={cn(
                "flex h-6 w-6 items-center justify-center rounded-full ring-offset-2 ring-offset-background transition-shadow",
                c.swatch,
                color === c.key && "ring-2 ring-foreground",
              )}
            />
          ))}
        </div>
      </div>
      <div className="space-y-1.5">
        <Label>Team lead</Label>
        <Select value={leadId} onValueChange={setLeadId} disabled={!canManage || !canChangeLead}>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {allUsers.map((u) => (
              <SelectItem key={u.id} value={u.id}>
                {u.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-1.5">
        <Label>Timezone</Label>
        <Select value={timezone} onValueChange={setTimezone} disabled={!canManage}>
          <SelectTrigger>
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
      </div>
      <Button variant="primary" className="w-fit" onClick={save} disabled={pending || !canManage}>
        {pending ? "Saving..." : "Save changes"}
      </Button>
    </div>
  );
}
