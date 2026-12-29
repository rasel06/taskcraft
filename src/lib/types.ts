export interface UserLite {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  role: { id: string; name: string } | null;
  // Set on the workspace directory (getAllUsers): who can be assigned where.
  teamIds?: string[];
}

export interface MemberDetail extends UserLite {
  bankId: string | null;
  fileNumber: string | null;
  mobile: string | null;
}

export type CycleStatus = "Upcoming" | "Active" | "Completed";

export interface CycleOverview {
  id: string;
  teamId: string;
  number: number;
  name: string | null;
  startDate: string;
  targetDate: string;
  status: CycleStatus;
  issueCount: number;
  progressPct: number;
}

export interface MilestoneLite {
  id: string;
  name: string;
}

export interface ProjectLite {
  id: string;
  name: string;
  teamId: string;
  milestones: MilestoneLite[];
  status: string;
  isDraft: boolean;
}

export interface ProjectOverview {
  id: string;
  name: string;
  description: string | null;
  status: string;
  priority: string;
  isDraft: boolean;
  createdAt: string;
  startDate: string | null;
  targetDate: string | null;
  issueCount: number;
  creatorId: string | null;
  // Without the creator.
  memberIds: string[];
  canManage: boolean;
  canDelete: boolean;
  team: { id: string; name: string; identifier: string; color: string; icon: string };
  lead: { id: string; name: string; avatarUrl: string | null };
}

// What the Edit project dialog needs beyond the overview.
export interface ProjectSetup {
  // `issues` is how many are in the status.
  workflow: { id: string; presetId: string | null; name: string; isDefault: boolean; progress: number | null; issues: number }[];
  milestones: { id: string; name: string; description: string | null; issues: number }[];
  can: { changeWorkflow: boolean; removeStatus: boolean; createMilestone: boolean; editMilestone: boolean; removeMilestone: boolean };
}

export interface TeamWithProjects {
  id: string;
  name: string;
  identifier: string;
  icon: string;
  color: string;
  timezone: string;
  projects: (ProjectLite & { canCreateIssue: boolean })[];
  memberIds: string[];
  lead: { id: string; name: string; avatarUrl: string | null } | null;
  canManage: boolean;
  canChangeLead: boolean;
  canCreateProject: boolean;
}
