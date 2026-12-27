"use client";

import * as React from "react";
import { Bookmark, RotateCcw, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteFilter, saveFilter } from "@/actions/saved-filters";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuPortal,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { callAction } from "@/lib/action-result";
import { sameName } from "@/lib/labels";
import { DEFAULT_SETUP, MAX_FILTER_NAME, sameSetup, type BoardSetup, type SavedFilterDef } from "@/lib/saved-filters";

const SavedFiltersContext = React.createContext<SavedFilterDef[]>([]);

export function SavedFiltersProvider({ filters, children }: { filters: SavedFilterDef[]; children: React.ReactNode }) {
  return <SavedFiltersContext.Provider value={filters}>{children}</SavedFiltersContext.Provider>;
}

const problem = (err: unknown, fallback: string) => toast.error(err instanceof Error ? err.message : fallback);

export function SavedFilters({ setup, onApply }: { setup: BoardSetup; onApply: (setup: BoardSetup) => void }) {
  const filters = React.useContext(SavedFiltersContext);
  const [saving, setSaving] = React.useState(false);
  // The last one used here, offered as the name when saving changes to it.
  const [lastId, setLastId] = React.useState<string | null>(null);
  const active = filters.find((f) => sameSetup(f.setup, setup));
  const isDefault = sameSetup(setup, DEFAULT_SETUP);

  async function remove(filter: SavedFilterDef) {
    try {
      await callAction(deleteFilter(filter.id));
      toast.success(`“${filter.name}” deleted`, {
        action: {
          label: "Undo",
          onClick: () => callAction(saveFilter({ name: filter.name, setup: filter.setup })).catch((err) => problem(err, "Failed to undo")),
        },
      });
    } catch (err) {
      problem(err, "Failed to delete");
    }
  }

  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className="h-7 gap-1.5 text-xs" title="Saved filters">
            <Bookmark className={active ? "h-3.5 w-3.5 shrink-0 fill-current" : "h-3.5 w-3.5 shrink-0"} />
            <span className="max-w-40 truncate">{active?.name ?? "Saved"}</span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-w-72">
          <DropdownMenuLabel>Saved filters</DropdownMenuLabel>
          {filters.length === 0 && <p className="px-2 pb-1.5 text-xs text-muted-foreground">None yet. Set up the board, then save it here.</p>}
          {filters.map((filter) => (
            <DropdownMenuCheckboxItem
              key={filter.id}
              checked={filter.id === active?.id}
              onSelect={() => {
                setLastId(filter.id);
                onApply(filter.setup);
              }}
            >
              <span className="truncate">{filter.name}</span>
            </DropdownMenuCheckboxItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={isDefault || !!active} onSelect={() => setSaving(true)}>
            <Save className="h-3.5 w-3.5" /> Save current filters…
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={isDefault}
            onSelect={() => {
              setLastId(null);
              onApply(DEFAULT_SETUP);
            }}
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset board
          </DropdownMenuItem>
          {filters.length > 0 && (
            <DropdownMenuSub>
              <DropdownMenuSubTrigger className="gap-2">
                <Trash2 className="h-3.5 w-3.5" /> Delete
              </DropdownMenuSubTrigger>
              <DropdownMenuPortal>
                <DropdownMenuSubContent className="max-h-80 max-w-72 overflow-y-auto">
                  {filters.map((filter) => (
                    <DropdownMenuItem key={filter.id} onSelect={() => remove(filter)}>
                      <span className="truncate">{filter.name}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuSubContent>
              </DropdownMenuPortal>
            </DropdownMenuSub>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog open={saving} onOpenChange={setSaving}>
        <DialogContent>
          <SaveForm
            filters={filters}
            setup={setup}
            initialName={filters.find((f) => f.id === lastId)?.name ?? ""}
            onSaved={setLastId}
            onClose={() => setSaving(false)}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}

function SaveForm({
  filters,
  setup,
  initialName,
  onSaved,
  onClose,
}: {
  filters: SavedFilterDef[];
  setup: BoardSetup;
  initialName: string;
  onSaved: (id: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = React.useState(initialName);
  const [pending, setPending] = React.useState(false);
  const existing = filters.find((f) => sameName(f.name, name.trim()));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || pending) return;
    setPending(true);
    try {
      const { id } = await callAction(saveFilter({ name, setup }));
      onSaved(id);
      toast.success(`“${name.trim()}” saved`);
      onClose();
    } catch (err) {
      problem(err, "Failed to save");
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>Save current filters</DialogTitle>
        <DialogDescription>
          Keeps the search, filters, group, order and layout. Only you see it, and you can use it on every board.
        </DialogDescription>
      </DialogHeader>
      <div className="flex flex-col gap-1.5 px-5 py-4">
        <Label htmlFor="saved-filter-name">Name</Label>
        <Input
          id="saved-filter-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={MAX_FILTER_NAME}
          placeholder="Urgent and overdue"
          autoComplete="off"
          autoFocus
        />
        {existing && <p className="text-xs text-muted-foreground">This replaces your saved filter “{existing.name}”.</p>}
      </div>
      <DialogFooter className="justify-end">
        <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={!name.trim() || pending}>
          {pending ? "Saving..." : existing ? "Replace" : "Save"}
        </Button>
      </DialogFooter>
    </form>
  );
}
