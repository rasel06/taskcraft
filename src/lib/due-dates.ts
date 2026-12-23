// Due dates are calendar days, passed around as "YYYY-MM-DD" and never as a
// moment in time, so nobody sees another day because of their timezone. "Today"
// is always today in Dhaka, for the browser and the server alike.
export const TIME_ZONE = "Asia/Dhaka";
export const DUE_SOON_DAYS = 3;

const DAY_MS = 86_400_000;
const dayInDhaka = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const hourInDhaka = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", hourCycle: "h23" });

export function today(now = new Date()): string {
  return dayInDhaka.format(now);
}

export function hourOfDay(now = new Date()): number {
  return Number(hourInDhaka.format(now));
}

// The database hands a day back as midnight UTC.
export function toDay(date: Date | null | undefined): string | null {
  return date ? date.toISOString().slice(0, 10) : null;
}

export function fromDay(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

export function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^20\d{2}-\d{2}-\d{2}$/.test(value)) return false;
  const date = fromDay(value);
  // Rejects days that don't exist, such as 30 February.
  return !Number.isNaN(date.getTime()) && toDay(date) === value;
}

export function addDays(day: string, days: number): string {
  return toDay(new Date(fromDay(day).getTime() + days * DAY_MS))!;
}

export function daysUntil(day: string, from = today()): number {
  return Math.round((fromDay(day).getTime() - fromDay(from).getTime()) / DAY_MS);
}

export function formatDay(day: string, withYear = true): string {
  return fromDay(day).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric", ...(withYear && { year: "numeric" }) });
}

export type DueState = "none" | "overdue" | "soon" | "later";

// Finished and cancelled issues are never overdue or due soon.
export function dueState(issue: { dueDate: string | null; closed: boolean }, from = today()): DueState {
  if (!issue.dueDate) return "none";
  if (issue.closed) return "later";
  const days = daysUntil(issue.dueDate, from);
  return days < 0 ? "overdue" : days <= DUE_SOON_DAYS ? "soon" : "later";
}

// `short` is for places with hardly any room, such as collapsed cards.
export function dueLabel(day: string, from = today(), short = false): string {
  const days = daysUntil(day, from);
  if (short) return days < 0 ? `${-days}d late` : days === 0 ? "Today" : days === 1 ? "Tomorrow" : formatDay(day, false);
  if (days < 0) return `${-days} day${days === -1 ? "" : "s"} overdue`;
  if (days === 0) return "Due today";
  if (days === 1) return "Due tomorrow";
  return `Due ${formatDay(day, day.slice(0, 4) !== from.slice(0, 4))}`;
}
