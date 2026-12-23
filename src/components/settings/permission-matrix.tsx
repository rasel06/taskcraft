"use client";

import * as React from "react";
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from "@/components/ui/select";
import { ACTION_LABELS, SCOPE_LABELS } from "@/lib/grant-labels";
import { RESOURCES, allowedScopes, coversGrants, setGrant, type ActionKey, type Grants, type Resource, type Scope } from "@/lib/grants";
import { cn } from "@/lib/utils";

const COLUMNS = ["create", "read", "update", "delete"] as const;
const CELL = "px-1.5 py-2 align-top";

// One select per action. Options the signed-in user doesn't hold themselves are
// disabled; the server checks the same rule.
export function PermissionMatrix({
  value,
  held,
  onChange,
}: {
  value: Grants;
  held: Grants;
  onChange: (next: Grants) => void;
}) {
  function cell(resource: Resource, action: string) {
    if (!(action in RESOURCES[resource].actions)) return null;
    const key = `${resource}.${action}` as ActionKey;
    const scope = value[key];
    return (
      <Select value={scope ?? "none"} onValueChange={(v) => onChange(setGrant(value, key, v === "none" ? undefined : (v as Scope)))}>
        <SelectTrigger
          aria-label={`${RESOURCES[resource].label}: ${ACTION_LABELS[action]}`}
          className={cn("h-7 min-w-24 px-2 text-xs", !scope && "text-faint-foreground")}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="none">None</SelectItem>
          {allowedScopes(key).map((s) => (
            <SelectItem key={s} value={s} disabled={!coversGrants(held, setGrant(value, key, s))}>
              {SCOPE_LABELS[s]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  }

  return (
    <div className="overflow-x-auto rounded-md border border-border">
      <table className="w-full min-w-[46rem] text-sm">
        <thead>
          <tr className="border-b border-border bg-muted/40 text-left text-xs text-muted-foreground">
            <th scope="col" className="px-3 py-2 font-medium">
              Applies to
            </th>
            {COLUMNS.map((action) => (
              <th key={action} scope="col" className="px-1.5 py-2 font-medium">
                {ACTION_LABELS[action]}
              </th>
            ))}
            <th scope="col" className="px-1.5 py-2 font-medium">
              Other
            </th>
          </tr>
        </thead>
        <tbody>
          {(Object.keys(RESOURCES) as Resource[]).map((resource) => {
            const { label, own, actions } = RESOURCES[resource];
            const others = Object.keys(actions).filter((a) => !(COLUMNS as readonly string[]).includes(a));
            return (
              <tr key={resource} className="border-b border-border last:border-b-0">
                <th scope="row" className="w-56 px-3 py-2 text-left align-top font-normal">
                  <div className="text-foreground">{label}</div>
                  {own && <div className="text-[11px] text-faint-foreground">Own: {own}</div>}
                </th>
                {COLUMNS.map((action) => (
                  <td key={action} className={CELL}>
                    {cell(resource, action) ?? <span className="flex h-7 items-center px-2 text-faint-foreground">—</span>}
                  </td>
                ))}
                <td className={CELL}>
                  {others.map((action) => (
                    <div key={action} className="flex flex-col gap-0.5">
                      <span className="text-[11px] text-muted-foreground">{ACTION_LABELS[action]}</span>
                      {cell(resource, action)}
                    </div>
                  ))}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
