import type { IssueAttachment } from "@/lib/attachments";
import type { IssueStanding } from "@/lib/project-status";

export interface IssueView extends IssueStanding {
  id: string;
  title: string;
  status: string;
  // The percentage set on the issue itself, if any. `share` is what counts.
  ownProgress: number | null;
  priority: string;
  labels: string;
  createdAt: string;
  projectId: string;
  projectName: string;
  teamIdentifier: string;
  milestoneId: string | null;
  milestoneName: string | null;
  cycleId: string | null;
  // "YYYY-MM-DD"
  dueDate: string | null;
  // In a completed or cancelled status.
  closed: boolean;
  // Set when an open issue went without activity for longer than its priority allows.
  quiet: { hours: number; limit: number } | null;
  // Set on subtasks.
  parentId: string | null;
  // How many of its subtasks are closed. Null when it has none.
  subtasks: { done: number; total: number } | null;
  // The open issues an open issue waits for.
  blockedBy: string[];
  assignees: { id: string; name: string; avatarUrl: string | null }[];
  attachments: IssueAttachment[];
  commentCount: number;
  hasNewDiscussion: boolean;
  canEdit: boolean;
}

// An issue as it is listed on another one that is linked to it.
export interface IssueLink {
  id: string;
  projectId: string;
  // Null when the viewer can't open it.
  title: string | null;
  status: string | null;
  closed: boolean;
  assignees: { id: string; name: string; avatarUrl: string | null }[];
}

export interface IssueLinks {
  parent: IssueLink | null;
  subtasks: IssueLink[];
  blockedBy: IssueLink[];
  blocking: IssueLink[];
}
