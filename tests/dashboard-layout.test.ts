import assert from "node:assert/strict";
import { test } from "node:test";
import { CARD_IDS, DEFAULT_LAYOUT, moveCard, nearestSpan, parseLayout, resizeCard, serializeLayout, toggleCard } from "@/lib/dashboard-layout";

const order = (layout: { id: string }[]) => layout.map((c) => c.id).join(" ");

test("a saved layout comes back the same", () => {
  const layout = toggleCard(resizeCard(moveCard(DEFAULT_LAYOUT, "projects", "mine", false), "weeks", 3), "weeks");
  assert.deepEqual(parseLayout(serializeLayout(layout)), layout);
  // Safe in a cookie without escaping.
  assert.match(serializeLayout(layout), /^[a-z0-9.-]+$/);
});

test("a damaged layout still shows every card once", () => {
  for (const value of [undefined, null, "", "nonsense", "weeks", "weeks-5", "weeks-8.weeks-3", "<script>-12.progress-4", "...---"]) {
    const layout = parseLayout(value);
    assert.deepEqual(layout.map((c) => c.id).sort(), [...CARD_IDS].sort(), String(value));
  }
  assert.deepEqual(parseLayout(undefined), DEFAULT_LAYOUT);
  assert.deepEqual(parseLayout("projects-6.weeks-5").slice(0, 2), [{ id: "projects", span: 6 }, { id: "weeks", span: 8 }]);
});

test("cards move before or after another one", () => {
  assert.equal(order(moveCard(DEFAULT_LAYOUT, "projects", "weeks", false)), "mine projects weeks progress attention priorities");
  assert.equal(order(moveCard(DEFAULT_LAYOUT, "mine", "weeks", true)), "weeks mine progress attention priorities projects");
  assert.equal(moveCard(DEFAULT_LAYOUT, "mine", "mine", true), DEFAULT_LAYOUT);
});

test("collapsing a card again opens it, and moving or resizing it keeps it collapsed", () => {
  const collapsed = toggleCard(DEFAULT_LAYOUT, "weeks");
  assert.deepEqual(collapsed.filter((c) => c.collapsed).map((c) => c.id), ["weeks"]);
  assert.deepEqual(toggleCard(collapsed, "weeks"), DEFAULT_LAYOUT);
  const changed = resizeCard(moveCard(collapsed, "weeks", "projects", true), "weeks", 6);
  assert.deepEqual(changed.at(-1), { id: "weeks", span: 6, collapsed: true });
});

test("dragging an edge picks the closest width", () => {
  assert.deepEqual([-1, 0.26, 0.32, 0.52, 0.64, 0.76, 0.95, 2].map(nearestSpan), [3, 3, 4, 6, 8, 9, 12, 12]);
});
