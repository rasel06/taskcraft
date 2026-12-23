"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { authorize } from "@/lib/auth";
import { isHexColor, isProjectStatusCategory, type StatusKind } from "@/lib/project-status";
import type { Prisma } from "@prisma/client";
import { UserError, reportErrors } from "@/lib/action-result";

// Project and issue statuses are two tables with the same shape; these actions
// serve both. Project statuses are workspace-wide; issue statuses belong to one
// project, so every issue call carries that `projectId`. Project.status /
// Issue.status store the status *name*, so renames and deletes cascade to the
// owning rows here.

interface StatusInput {
  name: string;
  color: string;
  category: string;
}

const LABEL = { project: "project", issue: "issue" } as const;

function assertKind(kind: string): asserts kind is StatusKind {
  if (kind !== "project" && kind !== "issue") throw new UserError("Unknown status type");
}

type Tx = Prisma.TransactionClient | typeof prisma;

// Both delegates share a shape; IssueStatus only adds `projectId`, so type them
// as the issue one. `scopeWhere` only ever adds projectId for issue statuses.
function statusTable(kind: StatusKind, tx: Tx = prisma) {
  return (kind === "issue" ? tx.issueStatus : tx.projectStatus) as unknown as Tx["issueStatus"];
}

interface Scope {
  kind: StatusKind;
  // Set for issue statuses (the owning project); null for project statuses.
  projectId: string | null;
  actor: { id: string; name: string };
}

// Row filter for the status table within a scope.
function scopeWhere(scope: Scope): { projectId?: string } {
  return scope.projectId ? { projectId: scope.projectId } : {};
}

function moveOwners(scope: Scope, tx: Tx, from: string, to: string) {
  if (scope.kind === "issue") {
    return tx.issue.updateMany({ where: { projectId: scope.projectId!, status: from }, data: { status: to } });
  }
  return tx.project.updateMany({ where: { status: from }, data: { status: to } });
}

function countOwners(scope: Scope, name: string) {
  if (scope.kind === "issue") return prisma.issue.count({ where: { projectId: scope.projectId!, status: name } });
  return prisma.project.count({ where: { status: name } });
}

async function authorizeStatus(
  action: "create" | "update" | "delete",
  kind: string,
  projectId?: string | null,
): Promise<Scope> {
  assertKind(kind);
  if (kind === "project") {
    const actor = await authorize({ action: `project_status.${action}` });
    return { kind, projectId: null, actor };
  }
  if (!projectId) throw new UserError("Project is required");
  const actor = await authorize({ action: `issue_status.${action}` });
  await authorize({ action: "project.read", projectId });
  return { kind, projectId, actor };
}

// Fetch a status and make sure it belongs to the scope being edited.
async function findInScope(scope: Scope, id: string) {
  const row = await statusTable(scope.kind).findFirst({ where: { id, ...scopeWhere(scope) } });
  if (!row) throw new UserError("Status not found");
  return row;
}

function validate(input: StatusInput) {
  const name = input.name.trim();
  if (!name) throw new UserError("Status name is required");
  if (name.length > 40) throw new UserError("Status name must be 40 characters or fewer");
  if (!isHexColor(input.color)) throw new UserError("Pick a valid color");
  if (!isProjectStatusCategory(input.category)) throw new UserError("Pick a valid category");
  return { name, color: input.color.toLowerCase(), category: input.category };
}

async function assertNameFree(scope: Scope, name: string, exceptId?: string) {
  // Case-insensitive uniqueness, done in JS so it behaves the same on SQLite and Postgres.
  const all = await statusTable(scope.kind).findMany({ where: scopeWhere(scope), select: { id: true, name: true } });
  if (all.some((s) => s.id !== exceptId && s.name.toLowerCase() === name.toLowerCase())) {
    throw new UserError(`A ${LABEL[scope.kind]} status named "${name}" already exists${scope.projectId ? " in this project" : ""}`);
  }
}

function revalidate(scope: Scope) {
  revalidatePath("/settings/projects/statuses");
  revalidatePath("/", "layout");
}

export const createStatus = reportErrors(async function (kindArg: StatusKind, input: StatusInput, projectId?: string | null) {
  // Issue statuses come from the preset library (issue-status-presets.ts);
  // names, colors and categories are edited there, not per project.
  if (kindArg === "issue") throw new UserError("Issue statuses are managed from the status presets");
  const scope = await authorizeStatus("create", kindArg, projectId);
  const data = validate(input);
  await assertNameFree(scope, data.name);

  const last = await statusTable(scope.kind).findFirst({
    where: scopeWhere(scope),
    orderBy: { position: "desc" },
    select: { position: true },
  });
  // projectId is present exactly when the table has that column (issue statuses).
  const createData = { ...data, ...scopeWhere(scope), position: (last?.position ?? -1) + 1 };
  const status = await statusTable(scope.kind).create({ data: createData as Prisma.IssueStatusUncheckedCreateInput });
  revalidate(scope);
  return status;
});

export const updateStatus = reportErrors(async function (kindArg: StatusKind, id: string, input: StatusInput, projectId?: string | null) {
  // Issue statuses come from the preset library (issue-status-presets.ts);
  // names, colors and categories are edited there, not per project.
  if (kindArg === "issue") throw new UserError("Issue statuses are managed from the status presets");
  const scope = await authorizeStatus("update", kindArg, projectId);
  const data = validate(input);
  const before = await findInScope(scope, id);
  await assertNameFree(scope, data.name, id);

  const status = await prisma.$transaction(async (tx) => {
    const updated = await statusTable(scope.kind, tx).update({ where: { id }, data });
    if (before.name !== data.name) await moveOwners(scope, tx, before.name, data.name);
    return updated;
  });
  revalidate(scope);
  return status;
});

export const setDefaultStatus = reportErrors(async function (kindArg: StatusKind, id: string, projectId?: string | null) {
  const scope = await authorizeStatus("update", kindArg, projectId);
  await findInScope(scope, id);

  await prisma.$transaction(async (tx) => {
    await statusTable(scope.kind, tx).updateMany({ where: { ...scopeWhere(scope), isDefault: true }, data: { isDefault: false } });
    await statusTable(scope.kind, tx).update({ where: { id }, data: { isDefault: true } });
  });
  revalidate(scope);
});

export const reorderStatuses = reportErrors(async function (kindArg: StatusKind, orderedIds: string[], projectId?: string | null) {
  const scope = await authorizeStatus("update", kindArg, projectId);
  const existing = await statusTable(scope.kind).findMany({ where: scopeWhere(scope), select: { id: true } });
  const known = new Set(existing.map((s) => s.id));
  if (orderedIds.length !== known.size || !orderedIds.every((id) => known.has(id))) {
    throw new UserError("Status list is out of date, refresh and try again");
  }

  await prisma.$transaction(async (tx) => {
    for (const [position, id] of orderedIds.entries()) {
      await statusTable(scope.kind, tx).update({ where: { id }, data: { position } });
    }
  });
  revalidate(scope);
});

// Rows on the deleted status are moved to `replacementId` so none are left
// pointing at a status that no longer exists.
export const deleteStatus = reportErrors(async function (
  kindArg: StatusKind,
  id: string,
  replacementId?: string | null,
  projectId?: string | null,
) {
  const scope = await authorizeStatus("delete", kindArg, projectId);
  const target = await findInScope(scope, id);
  if (target.isDefault) throw new UserError("Make another status the default before deleting this one");

  const total = await statusTable(scope.kind).count({ where: scopeWhere(scope) });
  if (total <= 1) throw new UserError("At least one status is required");

  const inUse = await countOwners(scope, target.name);
  let replacementName: string | null = null;
  if (inUse > 0) {
    if (!replacementId || replacementId === id) throw new UserError(`Choose a status to move existing ${LABEL[scope.kind]}s to`);
    const replacement = await findInScope(scope, replacementId).catch(() => null);
    if (!replacement) throw new UserError("Replacement status not found");
    replacementName = replacement.name;
  }

  await prisma.$transaction(async (tx) => {
    if (replacementName) await moveOwners(scope, tx, target.name, replacementName);
    await statusTable(scope.kind, tx).delete({ where: { id } });
    await recordAudit(
      {
        action: "status.deleted",
        actor: scope.actor,
        target: { id, name: target.name },
        changes: [{ field: "kind", from: `${LABEL[scope.kind]} status` }, ...(replacementName ? [{ field: `${LABEL[scope.kind]}s moved to`, to: replacementName }] : [])],
      },
      tx,
    );
  });
  revalidate(scope);
  return { moved: inUse, to: replacementName };
});
