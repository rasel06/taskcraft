// Runs once when the server starts. Reminders and emptying the trash run in production only, so a
// development copy of the data never messages real people on a schedule.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.NODE_ENV === "production") {
    const { startDueReminders } = await import("@/lib/notify/due-reminders");
    startDueReminders();
    const { startTrashCleanup } = await import("@/lib/trash");
    startTrashCleanup();
  }
}
