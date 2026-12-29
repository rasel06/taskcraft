// Bulk edits, shared by the board and the Server Action.
export const MAX_BULK_ISSUES = 100;

// People and labels are added or removed one at a time, so whatever else an
// issue already has stays on it.
export interface BulkChange {
  status?: string;
  priority?: string;
  // "YYYY-MM-DD", or null to remove it
  dueDate?: string | null;
  // Of the project all the issues are in, or null to remove it
  milestoneId?: string | null;
  // 0 to 99, or null for automatic
  progress?: number | null;
  addAssigneeId?: string;
  removeAssigneeId?: string;
  addLabel?: string;
  removeLabel?: string;
}

export interface BulkResult {
  changed: string[];
  // Already as asked.
  unchanged: string[];
  failed: { id: string; reason: string }[];
}
