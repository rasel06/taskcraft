import type { Prisma } from "@prisma/client";
import { isSqlite } from "@/lib/prisma";

// Subtasks (Issue.parentId) and what an issue waits for (IssueBlock).
// Subtasks go one level deep and stay in their parent's project. Blockers may be
// in any project, but never form a circle.

export const MAX_BLOCKERS = 20;

type Tx = Prisma.TransactionClient;

// Take this first in a transaction that changes links: the rules below look at
// several issues, so two changes at once could break them together. SQLite has
// only one writer at a time.
export async function lockLinks(tx: Tx) {
  if (!isSqlite) await tx.$executeRaw`SELECT pg_advisory_xact_lock(748201)`;
}

// Why an issue can't be a subtask of `parentId`, or null when it can. Leave out
// `id` for an issue that is about to be created.
export async function parentProblem(tx: Tx, issue: { id?: string; projectId: string }, parentId: string): Promise<string | null> {
  if (parentId === issue.id) return "An issue can't be its own subtask";
  const parent = await tx.issue.findUnique({ where: { id: parentId }, select: { projectId: true, parentId: true } });
  if (!parent || parent.projectId !== issue.projectId) return "Pick a parent issue from the same project";
  if (parent.parentId) return `${parentId} is a subtask itself, so it can't have subtasks`;
  if (issue.id && (await tx.issue.count({ where: { parentId: issue.id } })) > 0) {
    return `${issue.id} has subtasks, so it can't become a subtask`;
  }
  return null;
}

// Why an issue can't wait for `blockerId`, or null when it can.
export async function blockerProblem(tx: Tx, issueId: string, blockerId: string): Promise<string | null> {
  if (issueId === blockerId) return "An issue can't be blocked by itself";
  if ((await tx.issue.count({ where: { id: blockerId } })) === 0) return "Issue not found";
  // Follows what the blocker waits for, and what that waits for, and so on.
  const seen = new Set([blockerId]);
  let next = [blockerId];
  while (next.length > 0) {
    const rows = await tx.issueBlock.findMany({ where: { blockedId: { in: next } }, select: { blockerId: true } });
    next = [...new Set(rows.map((r) => r.blockerId))].filter((id) => !seen.has(id));
    if (next.includes(issueId)) return `${blockerId} is already waiting for ${issueId}`;
    next.forEach((id) => seen.add(id));
  }
  return null;
}
