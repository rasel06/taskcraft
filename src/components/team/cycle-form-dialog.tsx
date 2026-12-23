"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { format } from "date-fns";
import { CalendarIcon } from "lucide-react";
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
import { Label } from "@/components/ui/label";
import { Popover, PopoverTrigger, PopoverContent } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { Field, FormError, RequiredMark } from "@/components/ui/form";
import { createCycle, updateCycle } from "@/actions/cycles";
import { callAction } from "@/lib/action-result";
import type { CycleOverview } from "@/lib/types";

function DateField({
  label,
  date,
  onChange,
  required,
}: {
  label: string;
  date: Date | undefined;
  onChange: (d: Date | undefined) => void;
  required?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <Label>
        {label}
        {required && <RequiredMark />}
      </Label>
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="outline" className="w-full justify-start font-normal">
            <CalendarIcon className="h-4 w-4 text-muted-foreground" />
            {date ? format(date, "MMM d, yyyy") : <span className="text-muted-foreground">Set date</span>}
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-0">
          <Calendar mode="single" selected={date} onSelect={onChange} />
        </PopoverContent>
      </Popover>
    </div>
  );
}

export function CycleFormDialog({
  teamId,
  cycle,
  trigger,
}: {
  teamId: string;
  cycle?: CycleOverview;
  trigger: React.ReactNode;
}) {
  const router = useRouter();
  const isEdit = !!cycle;
  const [open, setOpen] = React.useState(false);
  const [name, setName] = React.useState(cycle?.name ?? "");
  const [startDate, setStartDate] = React.useState<Date | undefined>(
    cycle ? new Date(cycle.startDate) : undefined,
  );
  const [targetDate, setTargetDate] = React.useState<Date | undefined>(
    cycle ? new Date(cycle.targetDate) : undefined,
  );
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const rangeError =
    startDate && targetDate && targetDate <= startDate ? "Target date must be after the start date" : null;

  function reset() {
    setName(cycle?.name ?? "");
    setStartDate(cycle ? new Date(cycle.startDate) : undefined);
    setTargetDate(cycle ? new Date(cycle.targetDate) : undefined);
    setError(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (pending) return;
    if (!startDate || !targetDate) {
      setError("Start and target dates are required");
      return;
    }
    if (targetDate <= startDate) {
      setError("Target date must be after the start date");
      return;
    }
    setError(null);
    setPending(true);
    try {
      if (isEdit) {
        await callAction(updateCycle(cycle.id, {
          name,
          startDate: startDate.toISOString(),
          targetDate: targetDate.toISOString(),
        }));
        toast.success("Cycle updated");
      } else {
        await callAction(createCycle({
          teamId,
          name,
          startDate: startDate.toISOString(),
          targetDate: targetDate.toISOString(),
        }));
        toast.success("Cycle created");
      }
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save cycle");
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
      <DialogContent>
        <form onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{isEdit ? "Edit cycle" : "New cycle"}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-4 px-5 py-4">
            <FormError message={error} />
            <Field label="Name" htmlFor="cycle-name" hint="Optional — cycles are also numbered automatically.">
              <Input
                id="cycle-name"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Cycle name"
              />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <DateField label="Start date" date={startDate} onChange={setStartDate} required />
              <DateField label="Target date" date={targetDate} onChange={setTargetDate} required />
            </div>
            {rangeError && <p className="text-[11px] text-red-600 dark:text-red-400">{rangeError}</p>}
          </div>
          <DialogFooter className="justify-end">
            <Button type="submit" variant="primary" disabled={pending || !!rangeError}>
              {pending ? "Saving..." : isEdit ? "Save changes" : "Create cycle"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
