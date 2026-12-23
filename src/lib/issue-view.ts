import type { IssueAttachment } from "@/lib/attachments";

export interface IssueView {
  id: string;
  title: string;
  status: string;
  priority: string;
  labels: string;
  createdAt: string;
  projectId: string;
  projectName: string;
  teamIdentifier: string;
  milestoneName: string | null;
  cycleId: string | null;
  // "YYYY-MM-DD"
  dueDate: string | null;
  // In a completed or cancelled status.
  closed: boolean;
  // Set when an open issue went without activity for longer than its priority allows.
  quiet: { hours: number; limit: number } | null;
  assignees: { id: string; name: string; avatarUrl: string | null }[];
  attachments: IssueAttachment[];
  commentCount: number;
  hasNewDiscussion: boolean;
  canEdit: boolean;
}
