"use client";

import * as React from "react";
import { ArrowDown, ArrowUp, ChevronDown, GripVertical, MoreHorizontal, RotateCcw } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  DEFAULT_LAYOUT,
  moveCard,
  nearestSpan,
  parseLayout,
  resizeCard,
  serializeLayout,
  toggleCard,
  WIDTHS,
  type CardId,
  type PlacedCard,
  type Span,
} from "@/lib/dashboard-layout";
import { cn } from "@/lib/utils";

export type DashboardCards = Record<CardId, { title: string; note?: string; content: React.ReactNode }>;

// Below this width every card takes the whole row.
const SPAN: Record<Span, string> = {
  12: "lg:col-span-12",
  9: "lg:col-span-9",
  8: "lg:col-span-8",
  6: "lg:col-span-6",
  4: "lg:col-span-4",
  3: "lg:col-span-3",
};

const HEADER_BUTTON =
  "-my-1 shrink-0 rounded-md p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring";

const YEAR = 365 * 24 * 60 * 60;

// The page may come out of the browser's memory with an older layout than the
// one in the cookie. During hydration both are the same.
function currentLayout(cookie: string, fromServer: string | undefined) {
  if (typeof document === "undefined") return parseLayout(fromServer);
  const own = document.cookie.split("; ").find((c) => c.startsWith(`${cookie}=`));
  return parseLayout(own?.slice(cookie.length + 1));
}

function save(cookie: string, layout: PlacedCard[]) {
  document.cookie = `${cookie}=${serializeLayout(layout)}; path=/; max-age=${YEAR}; samesite=lax`;
}

export function DashboardGrid({ cards, cookie, saved }: { cards: DashboardCards; cookie: string; saved: string | undefined }) {
  const [layout, setLayout] = React.useState(() => currentLayout(cookie, saved));
  const [dragged, setDragged] = React.useState<CardId | null>(null);
  const [target, setTarget] = React.useState<{ id: CardId; after: boolean } | null>(null);
  const [resizing, setResizing] = React.useState<CardId | null>(null);
  const grid = React.useRef<HTMLDivElement>(null);
  const isDefault = serializeLayout(layout) === serializeLayout(DEFAULT_LAYOUT);

  function change(next: PlacedCard[]) {
    setLayout(next);
    save(cookie, next);
  }

  function endDrag() {
    setDragged(null);
    setTarget(null);
  }

  function dragOver(e: React.DragEvent<HTMLElement>, id: CardId) {
    if (!dragged) return;
    e.preventDefault();
    const box = e.currentTarget.getBoundingClientRect();
    // A card with the row to itself has others above and below it, not beside it.
    const alone = box.width > grid.current!.clientWidth * 0.8;
    const after = alone ? e.clientY > box.top + box.height / 2 : e.clientX > box.left + box.width / 2;
    if (target?.id !== id || target.after !== after) setTarget({ id, after });
  }

  function startResize(e: React.PointerEvent<HTMLElement>, id: CardId) {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    const left = handle.parentElement!.getBoundingClientRect().left;
    const width = grid.current!.clientWidth;
    let next = layout;
    const move = (event: PointerEvent) => {
      next = resizeCard(layout, id, nearestSpan((event.clientX - left) / width));
      setLayout(next);
    };
    const stop = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("lostpointercapture", stop);
      setResizing(null);
      change(next);
    };
    handle.setPointerCapture(e.pointerId);
    handle.addEventListener("pointermove", move);
    handle.addEventListener("lostpointercapture", stop);
    setResizing(id);
  }

  return (
    <div ref={grid} className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {layout.map(({ id, span, collapsed }, i) => {
        const { title, note, content } = cards[id];
        const over = dragged && dragged !== id && target?.id === id ? target : null;
        return (
          <section
            key={id}
            aria-labelledby={id}
            onDragOver={(e) => dragOver(e, id)}
            onDrop={(e) => {
              if (!dragged) return;
              e.preventDefault();
              if (target) change(moveCard(layout, dragged, target.id, target.after));
              endDrag();
            }}
            className={cn(
              "group/card relative flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-background p-4 shadow-sm dark:border-input sm:p-5",
              SPAN[span],
              // Its neighbors keep their height.
              collapsed && "self-start",
              dragged === id && "opacity-50",
              over && "ring-2 ring-primary",
              resizing === id && "select-none ring-2 ring-primary",
            )}
          >
            <div className="flex items-start gap-2">
              <div
                draggable
                title="Drag to move this card"
                onDragStart={(e) => {
                  const card = e.currentTarget.closest("section")!;
                  const box = card.getBoundingClientRect();
                  e.dataTransfer.effectAllowed = "move";
                  e.dataTransfer.setData("text/plain", title);
                  e.dataTransfer.setDragImage(card, e.clientX - box.left, e.clientY - box.top);
                  setDragged(id);
                }}
                onDragEnd={endDrag}
                className="flex min-w-0 flex-1 cursor-grab items-start gap-1.5 active:cursor-grabbing"
              >
                <GripVertical aria-hidden className="-ml-1.5 mt-0.5 h-4 w-4 shrink-0 text-faint-foreground" />
                <div className="flex min-w-0 flex-col gap-0.5">
                  <h2 id={id} className="text-sm font-semibold text-foreground">{title}</h2>
                  {note && !collapsed && <p className="text-xs text-muted-foreground">{note}</p>}
                </div>
              </div>
              <button
                type="button"
                aria-expanded={!collapsed}
                aria-controls={`${id}-content`}
                aria-label={`${collapsed ? "Expand" : "Collapse"} ${title}`}
                title={collapsed ? "Expand" : "Collapse"}
                onClick={() => change(toggleCard(layout, id))}
                className={HEADER_BUTTON}
              >
                <ChevronDown className={cn("h-4 w-4 transition-transform", collapsed && "-rotate-90")} />
              </button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={`Size and position of ${title}`}
                    className={cn(HEADER_BUTTON, "-ml-2 -mr-1.5")}
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-44">
                  {/* There is only one width on a small screen. */}
                  <div className="hidden lg:block">
                    <DropdownMenuLabel>Width</DropdownMenuLabel>
                    <DropdownMenuRadioGroup value={String(span)} onValueChange={(value) => change(resizeCard(layout, id, Number(value) as Span))}>
                      {WIDTHS.map((w) => (
                        <DropdownMenuRadioItem key={w.span} value={String(w.span)}>{w.label}</DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                    <DropdownMenuSeparator />
                  </div>
                  <DropdownMenuItem disabled={i === 0} onSelect={() => change(moveCard(layout, id, layout[i - 1].id, false))}>
                    <ArrowUp className="h-3.5 w-3.5" /> Move back
                  </DropdownMenuItem>
                  <DropdownMenuItem disabled={i === layout.length - 1} onSelect={() => change(moveCard(layout, id, layout[i + 1].id, true))}>
                    <ArrowDown className="h-3.5 w-3.5" /> Move forward
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem disabled={isDefault} onSelect={() => change(DEFAULT_LAYOUT)}>
                    <RotateCcw className="h-3.5 w-3.5" /> Reset all cards
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            {/* What's inside fits itself to the card, not to the window. */}
            <div id={`${id}-content`} className={cn("flex min-w-0 flex-1 flex-col gap-4 @container", collapsed && "hidden")}>{content}</div>

            {over && (
              <span
                aria-hidden
                className={cn(
                  "pointer-events-none absolute rounded-full bg-primary",
                  span === 12 ? "inset-x-0 h-1" : "inset-x-0 h-1 lg:inset-x-auto lg:inset-y-0 lg:h-auto lg:w-1",
                  span === 12 ? (over.after ? "-bottom-2.5" : "-top-2.5") : over.after ? "-bottom-2.5 lg:-right-2.5" : "-top-2.5 lg:-left-2.5",
                )}
              />
            )}
            {/* The menu does the same for the keyboard. */}
            <span
              aria-hidden
              title="Drag to resize"
              onPointerDown={(e) => startResize(e, id)}
              className="group/edge absolute inset-y-0 -right-2 z-10 hidden w-4 cursor-col-resize touch-none items-center justify-center lg:flex"
            >
              <span className={cn(
                  "h-10 w-1 rounded-full bg-input opacity-0 transition group-hover/card:opacity-100 group-hover/edge:bg-primary",
                  resizing === id && "bg-primary opacity-100",
                )} />
            </span>
          </section>
        );
      })}
    </div>
  );
}
