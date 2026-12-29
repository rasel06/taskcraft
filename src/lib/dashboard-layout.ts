// How someone arranged their Dashboard: the order of the cards, how wide each
// is and whether it is collapsed. Kept in a cookie in their browser, so the server can draw the page
// the right way at once.

export const CARD_IDS = ["mine", "weeks", "progress", "attention", "priorities", "projects"] as const;
export type CardId = (typeof CARD_IDS)[number];

// In twelfths of the page.
export const WIDTHS = [
  { span: 12, label: "Full" },
  { span: 9, label: "3/4" },
  { span: 8, label: "2/3" },
  { span: 6, label: "1/2" },
  { span: 4, label: "1/3" },
  { span: 3, label: "1/4" },
] as const;
export type Span = (typeof WIDTHS)[number]["span"];

export interface PlacedCard {
  id: CardId;
  span: Span;
  // Only the title shows.
  collapsed?: true;
}

export const DEFAULT_LAYOUT: PlacedCard[] = [
  { id: "mine", span: 12 },
  { id: "weeks", span: 8 },
  { id: "progress", span: 4 },
  { id: "attention", span: 8 },
  { id: "priorities", span: 4 },
  { id: "projects", span: 12 },
];

// One for each person, because colleagues may share a computer.
export const layoutCookie = (userId: string) => `taskcraft_dashboard_${userId}`;

export const serializeLayout = (layout: PlacedCard[]) => layout.map((c) => `${c.id}-${c.span}${c.collapsed ? "-collapsed" : ""}`).join(".");

// Anything can be in a cookie: what isn't understood is left out, and cards
// that are missing, such as ones added to the app later, go at the end.
export function parseLayout(value: string | null | undefined): PlacedCard[] {
  const layout: PlacedCard[] = [];
  for (const part of (value ?? "").split(".")) {
    const [id, span, state] = part.split("-");
    const known = DEFAULT_LAYOUT.find((c) => c.id === id);
    if (!known || layout.some((c) => c.id === id)) continue;
    layout.push({
      id: known.id,
      span: WIDTHS.find((w) => String(w.span) === span)?.span ?? known.span,
      ...(state === "collapsed" && { collapsed: true }),
    });
  }
  return [...layout, ...DEFAULT_LAYOUT.filter((c) => !layout.some((l) => l.id === c.id))];
}

// Puts a card right before or after another one.
export function moveCard(layout: PlacedCard[], id: CardId, target: CardId, after: boolean): PlacedCard[] {
  const card = layout.find((c) => c.id === id);
  if (!card || id === target) return layout;
  const rest = layout.filter((c) => c.id !== id);
  const at = rest.findIndex((c) => c.id === target);
  return at < 0 ? layout : rest.toSpliced(after ? at + 1 : at, 0, card);
}

export const resizeCard = (layout: PlacedCard[], id: CardId, span: Span) => layout.map((c) => (c.id === id ? { ...c, span } : c));

export const toggleCard = (layout: PlacedCard[], id: CardId) =>
  layout.map((c): PlacedCard => (c.id !== id ? c : c.collapsed ? { id: c.id, span: c.span } : { ...c, collapsed: true }));

// The width on offer that is closest to a share of the page, from 0 to 1.
export function nearestSpan(share: number): Span {
  return WIDTHS.reduce((best, w) => (Math.abs(w.span / 12 - share) < Math.abs(best.span / 12 - share) ? w : best)).span;
}
