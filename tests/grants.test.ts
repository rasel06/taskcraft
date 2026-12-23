import assert from "node:assert/strict";
import { test } from "node:test";
import { RESOURCE_GROUPS, actionLabel, actionsOf, explainGrant, matchingPreset, summarizeResource } from "@/lib/grant-labels";
import {
  RESOURCES, ACTION_KEYS, ADMIN_GRANTS, MANAGER_GRANTS, MEMBER_GRANTS, PRESETS, VIEWER_GRANTS, allowedScopes, coversGrants, isLockedRole,
  parseGrants, serializeGrants, setGrant, withRequiredReads,
} from "@/lib/grants";

test("parses valid grants and denies everything else by default", () => {
  assert.deepEqual(parseGrants(" project.read:member , issue.update:own"), { "project.read": "member", "issue.update": "own" });
  for (const csv of [null, undefined, "", "manage_teams,create_projects", "project.read", "project.read:", "project.read:everyone",
    "project.fly:all", "toString:all", "__proto__:all", "project.read:all:own", "comment.update:all", "team.create:member"]) {
    assert.deepEqual(parseGrants(csv), {}, String(csv));
  }
});

test("keeps the strongest scope when an action is listed twice", () => {
  assert.deepEqual(parseGrants("project.read:own,project.read:all,project.read:member"), { "project.read": "all" });
});

test("round-trips and only uses scopes each action offers", () => {
  for (const { grants } of PRESETS) assert.deepEqual(parseGrants(serializeGrants(grants)), grants);
  for (const key of ACTION_KEYS) assert.equal(ADMIN_GRANTS[key], allowedScopes(key).at(-1));
  assert.equal(serializeGrants({ "comment.update": "all" }), "");
});

test("compares grants by scope strength", () => {
  assert.ok(coversGrants(ADMIN_GRANTS, MEMBER_GRANTS));
  assert.ok(!coversGrants(MEMBER_GRANTS, ADMIN_GRANTS));
  assert.ok(coversGrants({ "issue.delete": "member" }, { "issue.delete": "own" }));
  assert.ok(!coversGrants({ "issue.delete": "own" }, { "issue.delete": "member" }));
  assert.ok(!coversGrants({}, { "issue.delete": "own" }));
  assert.ok(coversGrants({}, {}));
});

test("each preset covers the one before it, and already has the reads it needs", () => {
  const order = [VIEWER_GRANTS, MEMBER_GRANTS, MANAGER_GRANTS, ADMIN_GRANTS];
  assert.deepEqual(PRESETS.map((p) => p.grants), order);
  order.forEach((grants, i) => {
    assert.deepEqual(withRequiredReads(grants), grants);
    if (i > 0) assert.ok(coversGrants(grants, order[i - 1]) && !coversGrants(order[i - 1], grants));
  });
  assert.equal(MANAGER_GRANTS["project.delete"], "own");
});

test("widening an action widens the reads it needs", () => {
  assert.deepEqual(setGrant({}, "issue.update", "own"), { "issue.update": "own", "project.read": "own" });
  assert.deepEqual(setGrant({ "project.read": "member" }, "issue.update", "all"), { "project.read": "all", "issue.update": "all" });
  assert.deepEqual(setGrant({ "project.read": "all" }, "issue.update", "own"), { "project.read": "all", "issue.update": "own" });
  assert.deepEqual(setGrant({}, "project.create", "member"), { "project.create": "member", "project.read": "member", "team.read": "member" });
});

test("narrowing a read narrows or clears what depends on it", () => {
  const grants = setGrant(setGrant({}, "issue.update", "all"), "comment.create", "member");
  assert.deepEqual(setGrant(grants, "project.read", "own"), { "project.read": "own", "issue.update": "own" });
  assert.deepEqual(setGrant(grants, "project.read", undefined), {});
  assert.deepEqual(setGrant(ADMIN_GRANTS, "role.read", undefined)["role.update"], undefined);
  // Whatever is picked, the result never needs a read it doesn't have.
  for (const start of PRESETS) {
    for (const key of ACTION_KEYS) {
      for (const scope of [undefined, ...allowedScopes(key)]) {
        const next = setGrant(start.grants, key, scope);
        assert.equal(next[key], scope, `${start.name} ${key}`);
        assert.equal(serializeGrants(withRequiredReads(next)), serializeGrants(next), `${start.name} ${key}`);
      }
    }
  }
});

test("only the built-in Admin role is locked", () => {
  assert.ok(isLockedRole({ name: "Admin", isSystem: true }));
  assert.ok(!isLockedRole({ name: "Admin", isSystem: false }));
  assert.ok(!isLockedRole({ name: "Member", isSystem: true }));
});

test("the role editor offers and explains every action", () => {
  const shown = RESOURCE_GROUPS.flatMap((g) => g.resources);
  assert.deepEqual([...shown].sort(), Object.keys(RESOURCES).sort());
  assert.deepEqual(shown.flatMap(actionsOf).sort(), [...ACTION_KEYS].sort());
  for (const key of ACTION_KEYS) {
    assert.ok(actionLabel(key), key);
    if (allowedScopes(key).includes("own")) assert.notEqual(explainGrant(key, "own"), "Only their own", key);
  }
  for (const { name, grants } of PRESETS) assert.equal(matchingPreset(grants), name);
});

test("a role is summed up in plain words", () => {
  assert.equal(summarizeResource("project", MEMBER_GRANTS), "View in their teams; edit and delete their own");
  assert.equal(summarizeResource("member", ADMIN_GRANTS), "Create, view, edit, delete, and reset passwords");
  assert.equal(summarizeResource("team", MEMBER_GRANTS), "View in their teams; edit and manage members in teams they lead");
  assert.equal(summarizeResource("role", MEMBER_GRANTS), null);
});
