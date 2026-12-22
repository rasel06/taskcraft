"use client";

import * as React from "react";
import { AlertCircle } from "lucide-react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

/**
 * Shared form building blocks so every dialog and settings form looks and
 * behaves the same: a labelled field with an optional required marker, hint
 * text and an inline error, and a titled section to group related fields.
 */

export function RequiredMark() {
  return (
    <span aria-hidden className="text-red-500">
      {" *"}
    </span>
  );
}

export function Field({
  label,
  htmlFor,
  required,
  hint,
  error,
  className,
  labelAddon,
  children,
}: {
  label?: React.ReactNode;
  htmlFor?: string;
  required?: boolean;
  hint?: React.ReactNode;
  error?: string | null;
  className?: string;
  // Optional element shown on the right of the label row (e.g. a counter).
  labelAddon?: React.ReactNode;
  children: React.ReactNode;
}) {
  const hintId = hint && htmlFor ? `${htmlFor}-hint` : undefined;
  const errorId = error && htmlFor ? `${htmlFor}-error` : undefined;
  return (
    <div className={cn("space-y-1.5", className)}>
      {label && (
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor={htmlFor}>
            {label}
            {required && <RequiredMark />}
          </Label>
          {labelAddon}
        </div>
      )}
      {children}
      {error ? (
        <p id={errorId} className="flex items-center gap-1 text-[11px] text-red-600 dark:text-red-400">
          <AlertCircle className="h-3 w-3 shrink-0" />
          {error}
        </p>
      ) : hint ? (
        <p id={hintId} className="text-[11px] text-faint-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function FormSection({
  title,
  description,
  className,
  children,
}: {
  title?: string;
  description?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn("flex flex-col gap-3", className)}>
      {(title || description) && (
        <div className="flex flex-col gap-0.5">
          {title && (
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h3>
          )}
          {description && <p className="text-xs text-faint-foreground">{description}</p>}
        </div>
      )}
      {children}
    </section>
  );
}

/** A top-of-form error banner for failures that aren't tied to one field. */
export function FormError({ message }: { message?: string | null }) {
  if (!message) return null;
  return (
    <div
      role="alert"
      className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
    >
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
      <span>{message}</span>
    </div>
  );
}
