import assert from "node:assert/strict";
import { test } from "node:test";
import { ACTION_KEYS, ADMIN_GRANTS, MEMBER_GRANTS, allowedScopes, coversGrants, parseGrants, serializeGrants } from "@/lib/grants";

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
  for (const grants of [ADMIN_GRANTS, MEMBER_GRANTS]) assert.deepEqual(parseGrants(serializeGrants(grants)), grants);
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
