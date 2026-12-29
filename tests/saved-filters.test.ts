import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { getSavedFilters } from "@/lib/data";
import { ADMIN_GRANTS, serializeGrants } from "@/lib/grants";
import { prisma } from "@/lib/prisma";
import { DEFAULT_SETUP, MAX_FILTER_NAME, MAX_SAVED_FILTERS, readSetup, sameSetup, type BoardSetup } from "@/lib/saved-filters";
import * as optionActions from "@/actions/issue-options";
import * as filterActions from "@/actions/saved-filters";
import { unwrap } from "./unwrap";

const options = unwrap(optionActions);
const filters = unwrap(filterActions);
const run = randomUUID().slice(0, 8);
const L = (name: string) => `${name}-${run}`;
// Ann has no role at all: saving filters needs no permission.
const ids = { ann: "", bob: "" };
const signIn = (name: keyof typeof ids | null) => Object.assign(globalThis, { testSession: name && L(name) });
const setup = (more: Partial<BoardSetup>): BoardSetup => ({ ...DEFAULT_SETUP, ...more });

before(async () => {
  const role = await prisma.workspaceRole.create({ data: { name: L("admin"), permissions: serializeGrants(ADMIN_GRANTS) } });
  for (const name of ["ann", "bob"] as const) {
    ids[name] = (await prisma.user.create({
      data: { name: L(name), email: `${L(name)}@filters.invalid`, passwordHash: "x", roleId: name === "bob" ? role.id : null },
    })).id;
    await prisma.session.create({ data: { id: L(name), userId: ids[name], expiresAt: new Date(Date.now() + 600_000) } });
  }
});

beforeEach(async () => {
  signIn("ann");
  await prisma.savedFilter.deleteMany({ where: { user: { name: { endsWith: run } } } });
});

after(async () => {
  await prisma.user.deleteMany({ where: { name: { endsWith: run } } });
  await prisma.workspaceRole.deleteMany({ where: { name: { endsWith: run } } });
  await prisma.issueLabel.deleteMany({ where: { name: { endsWith: run } } });
  await prisma.$disconnect();
});

test("a saved filter comes back as it was", async () => {
  const everything: BoardSetup = {
    search: "ঋণ, “50%”", groupBy: "assignee", orderBy: "due", layout: "list",
    priorities: ["High", "Urgent"], due: ["overdue", "none"], quiet: true, blocked: true, labels: [L("a"), L("b")], milestones: ["Beta", "No milestone"],
  };
  await filters.saveFilter({ name: "  Mine ", setup: everything });
  const [saved, ...others] = await getSavedFilters(ids.ann);
  assert.equal(others.length, 0);
  assert.equal(saved.name, "Mine");
  assert.deepEqual(saved.setup, everything);
});

test("saving under the same name replaces, whatever the capitals", async () => {
  const first = await filters.saveFilter({ name: "Urgent", setup: setup({ priorities: ["Urgent"] }) });
  const second = await filters.saveFilter({ name: "URGENT", setup: setup({ priorities: ["High"] }) });
  assert.deepEqual([first.replaced, second.replaced, second.id], [false, true, first.id]);
  const saved = await getSavedFilters(ids.ann);
  assert.deepEqual(saved.map((f) => [f.name, f.setup.priorities]), [["URGENT", ["High"]]]);
});

test("everyone has their own filters", async () => {
  const { id } = await filters.saveFilter({ name: "Mine", setup: setup({ quiet: true }) });
  signIn("bob");
  await filters.saveFilter({ name: "Mine", setup: setup({ layout: "list" }) });
  await assert.rejects(filters.deleteFilter(id), /not found/);
  // A missing id must not count as "any filter".
  await assert.rejects(filters.deleteFilter(undefined as never), /not found/);
  assert.equal((await getSavedFilters(ids.ann))[0].setup.quiet, true);
  assert.equal((await getSavedFilters(ids.bob)).length, 1);
  signIn("ann");
  await filters.deleteFilter(id);
  assert.equal((await getSavedFilters(ids.ann)).length, 0);
  assert.equal((await getSavedFilters(ids.bob)).length, 1);
});

test("refuses what can't be saved, and drops what it doesn't know", async () => {
  const quiet = setup({ quiet: true });
  await assert.rejects(filters.saveFilter({ name: " ", setup: quiet }), /Enter a name/);
  await assert.rejects(filters.saveFilter({ name: "x".repeat(MAX_FILTER_NAME + 1), setup: quiet }), /characters or fewer/);
  await assert.rejects(filters.saveFilter({ name: "x", setup: DEFAULT_SETUP }), /first/);
  await assert.rejects(filters.saveFilter({ name: "x", setup: setup({ search: "x".repeat(201) }) }), /characters or fewer/);
  await assert.rejects(filters.saveFilter({ name: "x", setup: setup({ labels: Array.from({ length: 51 }, (_, i) => `l${i}`) }) }), /up to 50/);

  assert.deepEqual(readSetup({ groupBy: "toString", orderBy: 4, layout: "x", priorities: ["High", "?"], due: "overdue", labels: [1, "a", "a"], quiet: "yes" }),
    { ...DEFAULT_SETUP, priorities: ["High"], labels: ["a"] });
  assert.ok(sameSetup(setup({ priorities: ["High", "Urgent"], search: " a " }), setup({ priorities: ["Urgent", "High"], search: "a" })));

  await prisma.savedFilter.createMany({
    data: Array.from({ length: MAX_SAVED_FILTERS }, (_, i) => ({ userId: ids.ann, name: `f${i}`, setup: { quiet: true } })),
  });
  await assert.rejects(filters.saveFilter({ name: "one more", setup: quiet }), /Delete one first/);
  assert.equal((await filters.saveFilter({ name: "F3", setup: quiet })).replaced, true);
});

test("renaming a label reaches saved filters", async () => {
  signIn("bob");
  await options.createLabel({ name: L("old"), color: "#112233" });
  signIn("ann");
  await filters.saveFilter({ name: "Mine", setup: setup({ labels: [L("old"), L("other")] }) });
  signIn("bob");
  const { id } = await prisma.issueLabel.findUniqueOrThrow({ where: { name: L("old") } });
  await options.updateLabel(id, { name: L("new"), color: "#112233" });
  assert.deepEqual((await getSavedFilters(ids.ann))[0].setup.labels, [L("new"), L("other")]);
});
