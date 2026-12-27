"use server";

import { revalidatePath } from "next/cache";
import type { Prisma } from "@prisma/client";
import { UserError, reportErrors } from "@/lib/action-result";
import { recordAudit } from "@/lib/audit";
import { authorize } from "@/lib/auth";
import { PRIORITIES } from "@/lib/constants";
import { cleanLabels } from "@/lib/label-names";
import { MAX_LABEL_LENGTH, sameName } from "@/lib/labels";
import { containsText, isSqlite, prisma } from "@/lib/prisma";
import { isHexColor } from "@/lib/project-status";

// The workspace's shared labels, issue templates and response limits, managed
// at Settings > Issues.

const revalidate = () => revalidatePath("/", "layout");

interface LabelInput {
  name: string;
  color: string;
}

async function validateLabel(input: LabelInput, exceptId?: string) {
  const name = String(input.name).trim();
  if (!name) throw new UserError("Label name is required");
  if (name.length > MAX_LABEL_LENGTH) throw new UserError(`Label name must be ${MAX_LABEL_LENGTH} characters or fewer`);
  if (name.includes(",")) throw new UserError("Label names can't contain a comma");
  if (!isHexColor(input.color)) throw new UserError("Pick a valid color");
  const all = await prisma.issueLabel.findMany({ select: { id: true, name: true } });
  if (all.some((l) => l.id !== exceptId && sameName(l.name, name))) throw new UserError(`A label named "${name}" already exists`);
  return { name, color: input.color.toLowerCase() };
}

// Gives issues, templates and saved filters carrying `from`, however it is capitalized, the name `to`.
async function renameEverywhere(tx: Prisma.TransactionClient, from: string, to: string) {
  const renamed = (csv: string) =>
    csv
      .split(",")
      .map((name) => (sameName(name, from) ? to : name))
      .filter((name, i, names) => names.findIndex((other) => sameName(other, name)) === i)
      .join(",");
  const where = { labels: containsText(from) };
  // Locked, so labels someone changes at this moment aren't overwritten.
  // SQLite has no row locks, and only one writer at a time.
  if (!isSqlite) await tx.$queryRaw`SELECT id FROM "Issue" WHERE labels <> '' ORDER BY id FOR UPDATE`;
  for (const issue of await tx.issue.findMany({ where, select: { id: true, labels: true, updatedAt: true } })) {
    const labels = renamed(issue.labels);
    // Not something that happened to the issue, so it keeps its place in lists.
    if (labels !== issue.labels) await tx.issue.update({ where: { id: issue.id }, data: { labels, updatedAt: issue.updatedAt } });
  }
  for (const template of await tx.issueTemplate.findMany({ where, select: { id: true, labels: true } })) {
    const labels = renamed(template.labels);
    if (labels !== template.labels) await tx.issueTemplate.update({ where: { id: template.id }, data: { labels } });
  }
  for (const filter of await tx.savedFilter.findMany({ where, select: { id: true, labels: true } })) {
    const labels = renamed(filter.labels);
    if (labels !== filter.labels) await tx.savedFilter.update({ where: { id: filter.id }, data: { labels } });
  }
}

export const createLabel = reportErrors(async function (input: LabelInput) {
  await authorize({ action: "issue_label.create" });
  const data = await validateLabel(input);
  await prisma.$transaction(async (tx) => {
    await tx.issueLabel.create({ data });
    // Issues that already used this name take on its spelling.
    await renameEverywhere(tx, data.name, data.name);
  });
  revalidate();
});

export const updateLabel = reportErrors(async function (id: string, input: LabelInput) {
  await authorize({ action: "issue_label.update" });
  const before = await prisma.issueLabel.findUnique({ where: { id } });
  if (!before) throw new UserError("Label not found");
  const data = await validateLabel(input, id);
  await prisma.$transaction(async (tx) => {
    await tx.issueLabel.update({ where: { id }, data });
    if (before.name !== data.name) await renameEverywhere(tx, before.name, data.name);
  });
  revalidate();
});

// Issues keep the name; it just isn't offered any more.
export const deleteLabel = reportErrors(async function (id: string) {
  const actor = await authorize({ action: "issue_label.delete" });
  const label = await prisma.issueLabel.findUnique({ where: { id } });
  if (!label) throw new UserError("Label not found");
  await prisma.$transaction([prisma.issueLabel.delete({ where: { id } }), recordAudit({ action: "label.deleted", actor, target: label })]);
  revalidate();
});

interface TemplateInput {
  name: string;
  title: string;
  description: string;
  priority: string;
  labels: string[];
}

async function validateTemplate(input: TemplateInput, exceptId?: string) {
  const name = String(input.name).trim();
  if (!name) throw new UserError("Template name is required");
  if (name.length > 60) throw new UserError("Template name must be 60 characters or fewer");
  if (!(PRIORITIES as readonly string[]).includes(input.priority)) throw new UserError("Pick a valid priority");
  const all = await prisma.issueTemplate.findMany({ select: { id: true, name: true } });
  if (all.some((t) => t.id !== exceptId && sameName(t.name, name))) throw new UserError(`A template named "${name}" already exists`);
  return {
    name,
    title: String(input.title ?? "").trim(),
    description: String(input.description ?? "").trim(),
    priority: input.priority,
    labels: await cleanLabels(input.labels),
  };
}

export const createTemplate = reportErrors(async function (input: TemplateInput) {
  await authorize({ action: "issue_template.create" });
  await prisma.issueTemplate.create({ data: await validateTemplate(input) });
  revalidate();
});

export const updateTemplate = reportErrors(async function (id: string, input: TemplateInput) {
  await authorize({ action: "issue_template.update" });
  const data = await validateTemplate(input, id);
  const { count } = await prisma.issueTemplate.updateMany({ where: { id }, data });
  if (count === 0) throw new UserError("Template not found");
  revalidate();
});

export const deleteTemplate = reportErrors(async function (id: string) {
  const actor = await authorize({ action: "issue_template.delete" });
  const template = await prisma.issueTemplate.findUnique({ where: { id } });
  if (!template) throw new UserError("Template not found");
  await prisma.$transaction([
    prisma.issueTemplate.delete({ where: { id } }),
    recordAudit({ action: "template.deleted", actor, target: { id, name: template.name } }),
  ]);
  revalidate();
});

// No hours means no limit.
export const setResponseLimit = reportErrors(async function (priority: string, hours: number | null) {
  await authorize({ action: "response_limit.update" });
  if (!(PRIORITIES as readonly string[]).includes(priority)) throw new UserError("Pick a valid priority");
  if (hours === null) {
    await prisma.responseLimit.deleteMany({ where: { priority } });
  } else {
    if (!Number.isInteger(hours) || hours < 1 || hours > 720) throw new UserError("Pick a time between 1 hour and 30 days");
    await prisma.responseLimit.upsert({ where: { priority }, create: { priority, hours }, update: { hours } });
  }
  revalidate();
});
