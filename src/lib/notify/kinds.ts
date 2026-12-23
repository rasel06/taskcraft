// The switches in Settings > Notifications. Shared with the browser.
export const NOTIFICATION_KINDS = [
  { key: "assigned", label: "Assigned to you", description: "Someone assigns you to an issue" },
  { key: "issue", label: "Your issues", description: "Changes to issues you created or are assigned to" },
  { key: "comment", label: "Comments and replies", description: "On your issues and in discussions you joined. Chat only gets replies to you" },
  { key: "project", label: "Projects and teams", description: "Other changes in projects and teams you belong to" },
  { key: "due", label: "Due dates", description: "Once a day, when your issues are overdue, or due today or tomorrow" },
] as const;

export type NotificationKind = (typeof NOTIFICATION_KINDS)[number]["key"];

export const NOTIFICATION_CHANNELS = ["inbox", "chat"] as const;
export type NotificationChannel = (typeof NOTIFICATION_CHANNELS)[number];
