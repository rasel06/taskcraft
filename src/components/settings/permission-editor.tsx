"use client";

import * as React from "react";
import { ChevronRight, Info } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import {
  RESOURCE_GROUPS,
  SCOPE_LABELS,
  actionLabel,
  actionName,
  actionsOf,
  explainGrant,
  summarizeResource,
} from "@/lib/grant-labels";
import { ACTION_KEYS, RESOURCES, allowedScopes, coversGrants, setGrant, type ActionKey, type Grants, type Resource, type Scope } from "@/lib/grants";
import { cn } from "@/lib/utils";

const ALL_RESOURCES = RESOURCE_GROUPS.flatMap((g) => g.resources);
const NOT_YOURS = "You can't give out access you don't have yourself";

// One expandable row per kind of record, with a plain summary while closed.
// Choices the signed-in user doesn't hold themselves are disabled; the server
// checks the same rule.
export function PermissionEditor({ value, held, onChange }: { value: Grants; held: Grants; onChange: (next: Grants) => void }) {
  const [open, setOpen] = React.useState<Resource[]>([]);
  const [adjusted, setAdjusted] = React.useState<{ by: Resource; text: string } | null>(null);
  const allOpen = open.length === ALL_RESOURCES.length;

  function change(resource: Resource, key: ActionKey, scope: Scope | undefined) {
    const next = setGrant(value, key, scope);
    const others = ACTION_KEYS.filter((k) => k !== key && next[k] !== value[k]);
    setAdjusted(
      others.length === 0
        ? null
        : {
            by: resource,
            text: others.map((k) => `${actionName(k)} is now ${next[k] ? SCOPE_LABELS[next[k]] : "None"}`).join(". "),
          },
    );
    onChange(next);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <dl className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          {[
            ["Own", "what they created or lead"],
            ["Member", "anything in teams they belong to"],
            ["All", "the whole workspace"],
          ].map(([term, meaning]) => (
            <div key={term} className="flex gap-1">
              <dt className="font-medium text-foreground">{term}:</dt>
              <dd>{meaning}</dd>
            </div>
          ))}
        </dl>
        <button
          type="button"
          onClick={() => setOpen(allOpen ? [] : ALL_RESOURCES)}
          className="text-xs font-medium text-primary-soft-text hover:underline"
        >
          {allOpen ? "Collapse all" : "Expand all"}
        </button>
      </div>

      {RESOURCE_GROUPS.map((group) => (
        <section key={group.title} className="flex flex-col gap-1.5">
          <h4 className="text-xs font-medium text-muted-foreground">{group.title}</h4>
          <div className="divide-y divide-border rounded-md border border-border">
            {group.resources.map((resource) => {
              const isOpen = open.includes(resource);
              const summary = summarizeResource(resource, value);
              const panelId = `permissions-${resource}`;
              return (
                <div key={resource}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    aria-controls={panelId}
                    onClick={() => setOpen(isOpen ? open.filter((r) => r !== resource) : [...open, resource])}
                    className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
                  >
                    <ChevronRight className={cn("h-4 w-4 shrink-0 text-faint-foreground transition-transform", isOpen && "rotate-90")} />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:gap-3">
                      <span className="w-36 shrink-0 text-sm font-medium text-foreground">{RESOURCES[resource].label}</span>
                      <span className={cn("text-xs sm:pt-0.5", summary ? "text-muted-foreground" : "text-faint-foreground")}>
                        {summary ?? "No access"}
                      </span>
                    </span>
                  </button>
                  <div id={panelId} hidden={!isOpen} className="border-t border-border bg-muted/20 px-3 sm:pl-9">
                    {isOpen && (
                      <>
                        {actionsOf(resource).map((key) => (
                          <ActionRow key={key} action={key} value={value} held={held} onChange={(scope) => change(resource, key, scope)} />
                        ))}
                        {adjusted?.by === resource && (
                          <p role="status" className="mb-2.5 flex items-start gap-1.5 rounded-md bg-primary-soft-bg px-2.5 py-1.5 text-xs text-primary-soft-text">
                            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            <span>Also changed, because people can only act on what they can see. {adjusted.text}.</span>
                          </p>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

function ActionRow({
  action,
  value,
  held,
  onChange,
}: {
  action: ActionKey;
  value: Grants;
  held: Grants;
  onChange: (scope: Scope | undefined) => void;
}) {
  const id = React.useId();
  const scope = value[action];
  const scopes = allowedScopes(action);
  const canGive = (s: Scope) => s === scope || coversGrants(held, setGrant(value, action, s));

  return (
    <div className="flex flex-col gap-1.5 border-b border-border/60 py-2.5 last:border-b-0 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
      <div className="min-w-0">
        <div className="text-sm text-foreground">{actionLabel(action)}</div>
        <div id={`${id}-text`} className={cn("text-xs", scope ? "text-muted-foreground" : "text-faint-foreground")}>
          {explainGrant(action, scope)}
        </div>
      </div>
      {scopes.length === 1 ? (
        // Nothing to choose between, so it is simply on or off.
        <span title={canGive(scopes[0]) ? undefined : NOT_YOURS}>
          <Switch
            aria-label={actionName(action)}
            aria-describedby={`${id}-text`}
            checked={!!scope}
            disabled={!scope && !canGive(scopes[0])}
            onCheckedChange={(on) => onChange(on ? scopes[0] : undefined)}
          />
        </span>
      ) : (
        <div role="radiogroup" aria-label={actionName(action)} aria-describedby={`${id}-text`} className="flex shrink-0 self-start rounded-md border border-border bg-background p-0.5 sm:self-center">
          {[undefined, ...scopes].map((s) => {
            const disabled = !!s && !canGive(s);
            return (
              <label
                key={s ?? "none"}
                title={disabled ? NOT_YOURS : explainGrant(action, s)}
                className={cn(
                  "cursor-pointer rounded px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:text-foreground has-focus-visible:ring-1 has-focus-visible:ring-ring",
                  scope === s && (s ? "bg-primary text-primary-foreground hover:text-primary-foreground" : "bg-accent text-foreground"),
                  disabled && "cursor-not-allowed opacity-40 hover:text-muted-foreground",
                )}
              >
                <input type="radio" name={id} className="sr-only" checked={scope === s} disabled={disabled} onChange={() => onChange(s)} />
                {s ? SCOPE_LABELS[s] : "None"}
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}
