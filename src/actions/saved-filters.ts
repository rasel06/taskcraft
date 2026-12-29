"use server";

import { revalidatePath } from "next/cache";
import { UserError, reportErrors } from "@/lib/action-result";
import { getCurrentUser } from "@/lib/auth";
import { cleanLabels } from "@/lib/label-names";
import { sameName } from "@/lib/labels";
import { prisma } from "@/lib/prisma";
import {
  DEFAULT_SETUP,
  MAX_FILTER_LABELS,
  MAX_FILTER_MILESTONES,
  MAX_FILTER_NAME,
  MAX_FILTER_SEARCH,
  MAX_SAVED_FILTERS,
  readSetup,
  sameSetup,
  type BoardSetup,
} from "@/lib/saved-filters";

// Saved filters are personal: everything here is limited to the signed-in user's own.

async function requireUser() {
  const user = await getCurrentUser();
  if (!user) throw new UserError("Not signed in");
  return user;
}

// Replaces the person's filter of that name when there is one.
export const saveFilter = reportErrors(async function (input: { name: string; setup: BoardSetup }) {
  const user = await requireUser();
  const name = String(input?.name ?? "").trim();
  if (!name) throw new UserError("Enter a name");
  if (name.length > MAX_FILTER_NAME) throw new UserError(`The name must be ${MAX_FILTER_NAME} characters or fewer`);
  const setup = readSetup(input.setup);
  if (sameSetup(setup, DEFAULT_SETUP)) throw new UserError("Set a filter, search, group or order first");
  if (setup.search.length > MAX_FILTER_SEARCH) throw new UserError(`The search must be ${MAX_FILTER_SEARCH} characters or fewer`);
  if (setup.labels.length > MAX_FILTER_LABELS) throw new UserError(`Pick up to ${MAX_FILTER_LABELS} labels`);
  if (setup.milestones.length > MAX_FILTER_MILESTONES) throw new UserError(`Pick up to ${MAX_FILTER_MILESTONES} milestones`);

  const { labels, ...rest } = setup;
  const data = { name, labels: await cleanLabels(labels), setup: rest };
  const own = await prisma.savedFilter.findMany({ where: { userId: user.id }, select: { id: true, name: true } });
  const existing = own.find((f) => sameName(f.name, name));
  if (!existing && own.length >= MAX_SAVED_FILTERS) {
    throw new UserError(`You can save up to ${MAX_SAVED_FILTERS} filters. Delete one first.`);
  }
  const { id } = existing
    ? await prisma.savedFilter.update({ where: { id: existing.id }, data, select: { id: true } })
    : await prisma.savedFilter.create({ data: { ...data, userId: user.id }, select: { id: true } });
  revalidatePath("/", "layout");
  return { id, replaced: !!existing };
});

export const deleteFilter = reportErrors(async function (id: string) {
  const user = await requireUser();
  const { count } = await prisma.savedFilter.deleteMany({ where: { id: String(id), userId: user.id } });
  if (count === 0) throw new UserError("Saved filter not found");
  revalidatePath("/", "layout");
});
