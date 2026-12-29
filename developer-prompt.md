# Prompt for AI Developer: Build "TaskCraft" Project & Issue Management System

Copy and paste the prompt below into an advanced AI coding assistant (like Claude 3.5 Sonnet, Cursor, v0, or GPT-4o) to generate a fully functional, production-ready, dynamic Next.js application matching the TaskCraft interface and capabilities.

---

```text
You are an expert full-stack developer. Your task is to build a complete, production-ready, fully functional dynamic web application named "TaskCraft" — a modern project and issue management platform.

### Tech Stack Constraints
- Framework: Next.js (App Router, React Server Components where beneficial, Client Components for interactive states)
- CSS: Tailwind CSS (with highly polished dark mode support resembling linear/zinc aesthetics)
- Component Library: shadcn/ui (Radix UI primitives, dynamic dialogs, calendars, select lists, custom sheets)
- Database: SQLite (configured via Prisma ORM or Drizzle ORM for dynamic persistence)
- Icons: Lucide React

---

## DB SCHEMA DESIGN (SQLite + Prisma)
Implement the following schema to support the database relationships:

1. User
   - id: String (PK)
   - name: String
   - email: String (Unique)
   - avatarUrl: String?
   - projectsLed: Project[] (Relation to Project.lead)
   - projectMemberships: ProjectMember[]
   - teamMemberships: TeamMember[]
   - assignedIssues: Issue[]

2. Team
   - id: String (PK)
   - name: String
   - identifier: String (Unique, 3-4 letters uppercase, e.g., "FRO", used to prefix issue numbers)
   - timezone: String (e.g., "GMT+6:00 - Bangladesh Standard Time")
   - isPrivate: Boolean (Default: false)
   - parentTeamId: String? (Self-relation for sub-teams)
   - projects: Project[]
   - members: TeamMember[]

3. Project
   - id: String (PK)
   - name: String
   - description: String? (Supports rich descriptions / briefs)
   - status: String (e.g., "Backlog", "Planned", "Active", "Completed")
   - priority: String (e.g., "No priority", "Low", "Medium", "High")
   - leadId: String (FK to User)
   - startDate: DateTime?
   - targetDate: DateTime? (End date)
   - isDraft: Boolean (Default: false)
   - teamId: String (FK to Team)
   - milestones: Milestone[]
   - issues: Issue[]
   - members: ProjectMember[]

4. Milestone
   - id: String (PK)
   - projectId: String (FK to Project)
   - name: String
   - description: String?

5. Issue
   - id: String (PK) (Format: "[Team-Identifier]-[Auto-Increment Number]" e.g., "FRO-12")
   - title: String
   - description: String?
   - status: String (e.g., "Backlog", "Todo", "In Progress", "Done")
   - priority: String
   - assigneeId: String? (FK to User)
   - projectId: String (FK to Project)
   - createdAt: DateTime (Default: now)

6. TeamMember & ProjectMember
   - Explicit join tables linking Users to Teams and Projects with role definitions to enforce visibility restrictions.

---

## STEP-BY-STEP IMPLEMENTATION PLAN

Follow this structured, step-by-step development guide. Generate complete, robust code for each section, avoiding placeholders or truncated code.

### STEP 1: Main Layout & Sidebar Architecture (The Workspace View)
1. Set up a dark-themed responsive split sidebar layout. 
2. Sidebar items:
   - Global Search input triggering a command-menu style Search Modal.
   - Core Pages: Inbox, My Issues, Views, Roadmaps.
   - Dynamic Teams list (loaded from SQLite) with sub-menus: "Issues", "Cycles", "Roadmaps", "Settings".
   - Administration section: "Invite people".
3. Use a zinc-950 dark theme background (`bg-zinc-950`, border colors `border-zinc-800`, text colors `text-zinc-400` with high-contrast active states `text-zinc-100`).

### STEP 2: Team Creation & Management Settings (The Admin Portal)
1. Build a "Create Team" dialog matching the TaskCraft style:
   - Fields: Team Name, Team Identifier (auto-capitalize, max 4 letters), Icon selector, Timezone selector dropdown.
   - Options: Access toggle (Public vs "Private team - visible only to members and workspace admins") and a "Clone settings" dropdown to replicate cycles/workflows from an existing team.
2. Enforce validation: Ensure the identifier is unique and alphanumeric.
3. Build the Team Settings page layout:
   - Sidebar settings hierarchy:
     - Personal: Profile, Notifications, Preferences, Security, Agent Personalization.
     - Issues: Labels, Templates, SLAs.
     - Projects: Statuses.
     - Workspace: Members, Teams, Roles, Integrations.

### STEP 3: Multi-Stage Project Creator Drawer / Modal (Requirements 1 & 3)
1. Build the "New Project" creation modal. It must look like a high-fidelity sliding drawer or absolute-centered layout.
2. Form fields:
   - Project Name & Description (brief inputs).
   - "Project Lead" and "Members" dropdowns (dynamically populated from workspace users).
   - "Timeline": Start and Target (end) date selectors using a custom date range picker styled with shadcn/ui Popovers and Calendars. Include a granularity toggle for UI display: Day, Month, Quarter, Half-year, Year.
   - Inline Milestones:
     - Section inside the drawer showing an active list of project milestones.
     - Add milestone inline form: Milestone Name (input), Description (input), and an "Add" button.
     - Added milestones should show a list with a custom diamond icon next to them and edit/delete actions.
   - Automation: Add a decorative or mocked AI panel "Create with Agent" that simulates outline generation.
   - Actions: Dual primary buttons: "Save as draft" (sets `isDraft: true`) and "Publish" (sets `isDraft: false` and redirects to roadmap/project board).

### STEP 4: Advanced Issue Creator with Rapid Ingestion (Requirements 2, 4 & 5)
1. Build the "New Issue" modal:
   - Form fields: Issue Title, Description (rich textarea), Status selection (Backlog, Todo, etc.), Priority selection (No priority, Low, Medium, High), Assignee selection dropdown, Project dropdown, and Labels selector.
   - Attachment: Include a styled paperclip icon triggering local file selection (store mock URLs in SQLite or local state).
   - Core Feature: Include a "Create more" toggle at the bottom-left of the footer.
     - When toggle is ON: Clicking "Create issue" submits the database transaction, clears the title/description fields, displays a temporary success toast, and keeps the dialog open for the next task submission.
     - When toggle is OFF: Creating an issue closes the modal.
2. Create code to auto-calculate the Issue ID: On submission, read the parent Project -> Team identifier (e.g. FRO) and dynamically append the incremented integer for that team (e.g. FRO-1, FRO-2).

### STEP 5: Board Views, Searching & Filtering (Requirement 6)
1. Build a dynamic board/list page for a selected Project.
2. Features:
   - Backlog/Status lanes displaying issue cards. Each card must show: Issue ID (e.g., FRO-12), Title, Priority Icon, Assignee Avatar, and Creation Date.
   - Top filtering bar: Search input field, Group By selector, Order By selector, and filter badges.
3. Build the Global Search (Command-K style):
   - Command dialog that queries the SQLite database across issues and projects.
   - Users can type keyword queries. The search should support project-specific filtering (e.g., typing "FRO:" or selecting a Project chip first, then typing keywords to search exclusively within that project's issues).

### STEP 6: Multi-Project Access Control & Security Middleware (Requirement 7)
1. Enforce strict visibility rules:
   - A user can be assigned to multiple independent projects as a member.
   - If a Project belongs to a **Private Team**, configure check rules on the route and database fetch levels:
     - Retrieve the current user's team membership.
     - If the team is marked `isPrivate: true` and the current user is NOT in the `TeamMember` table for that team (and is not a workspace admin), deny page view and return a custom access-denied layout.
     - Hide private projects from the global search results and sidebar navigation unless the user has authorized membership.

---

### STYLING & DESIGN GUIDELINES
- Backgrounds: Deep black (`#09090b`) or heavy dark gray (`#18181b`).
- Card/Component borders: `border-zinc-800` or `border-zinc-900`.
- Milestone visual style: A solid cyan/blue or emerald diamond indicator (e.g., `w-3 h-3 rotate-45 border-2 bg-transparent border-emerald-500`).
- Dialog transitions: Smooth scale-up transitions or slide-in sheets.
- Toast notifications: Integrated shadcn/ui sonner or custom toasts for issue creation success.

Begin by generating the Prisma Database Schema, database seeding script (populating default users, teams, and initial statuses), and then build the full Next.js page structure!
```

---

## Implemented Beyond Original Scope

The sections above are the original build prompt. The live application has since grown past it. This section documents what actually exists today, so this file stays a trustworthy reference rather than a stale spec.

### Current state
- The original prompt says SQLite; the app runs on PostgreSQL. For local use without PostgreSQL, set `DATABASE_URL="file:./dev.db"` and run `npm run db:sqlite`, again after every schema change; run `npx prisma generate` when going back to PostgreSQL. Schema changes are applied with `prisma db push`, and there are no migration files yet. Restart `next dev` after `prisma generate`.
- `main` holds everything described here. Updating production needs the steps in `docs/release-permissions.md`.
- The user manual is `public/docs/user-manual.html`, opened from the question mark in the sidebar. Update it whenever a change alters what people see or may do.
- Settings has Profile, Notifications, Preferences, Security, Labels, Templates, SLAs, Statuses, Roles and Integrations. Members, Teams, Reports and Audit Log are pages of their own in the sidebar.

### Planned next
Nothing here is built yet. Each part starts only when it is asked for, and comes after the production release if possible.
- Better reports.
- With the release: an uploads volume, regular backups, versioned migrations and database indexes.

### Team access
- There are no public or private teams. A team and its projects are visible to its members, its lead, and roles whose `team.read` / `project.read` scope is All.
- `Team.isPrivate` is left over from the previous version, which still needs the column to start. Nothing reads it; drop it once going back to that version is no longer an option.

### Issue labels, templates and SLAs
- Managed at Settings → Issues, each with its own permissions (`issue_label`, `issue_template`, `response_limit`), which only Admin has at first. The actions are in `src/actions/issue-options.ts`.
- `Issue.labels` stores label names. `IssueLabel` is the shared list with colors; people may still type other names, shown with a gray dot. `cleanLabels()` tidies what is saved and uses the shared spelling. Renaming a shared label renames it on issues, templates and saved filters; deleting it leaves issues as they are.
- `IssueTemplate` fills title, description, priority and labels in the New issue dialog, without replacing what was typed.
- `ResponseLimit` holds hours per priority. An open issue whose last activity (change or comment) is older gets a "No activity for…" badge and can be filtered. It is worked out when a list is loaded, around the clock, weekends included. Nobody is notified.
- Boards can be filtered by label.
- When adding a permission, also add it to `ADMIN` in `scripts/backfill-permissions.js`: running that script gives it to the built-in Admin role, which can't be edited.

### Inbox
- Every notification goes to the Inbox (`Notification`, one row per person) and, where connected, to chat. All of it passes through `dispatchNotification()` in `src/lib/notify/index.ts`; callers say what each person's Inbox reads.
- Five kinds (`src/lib/notify/kinds.ts`): assigned to you, your issues, comments and replies, projects and teams, due dates. Settings → Notifications has a switch for each, separately for Inbox and chat. Everything is on unless a `NotificationMute` row turns it off. Slack channel posts are not affected, only mentions.
- The Inbox reaches a few people chat doesn't: the issue's creator, and for comments its assignees and everyone in the thread. Chat only gets replies, for whoever is replied to.
- What you did yourself is listed under All, already read. Your own comments aren't listed.
- Opening an issue marks its entries as read. Entries disappear with their issue, comment or project, and are hidden while the person can't open the project.
- The sidebar shows the unread count and refreshes it every minute, when moving between pages and when returning to the tab (`/api/inbox/unread`).

### Notifications (Telegram + Slack)
- Per-user Telegram linking: a member generates a one-time code in Settings → Notifications, sends `/start <code>` to the workspace bot (long-polled by `scripts/telegram-bot.js`, run via `npm run telegram:bot`), which links their `telegramChatId`.
- Slack: a single workspace Incoming Webhook (`SLACK_WEBHOOK_URL`) posts to one channel. Members can optionally link their own Slack member ID (`slackUserId`) in Settings → Notifications to get `@mentioned` in that channel's messages instead of just seeing an unaddressed broadcast.
- Events covered: project create/update/status-change/member-add/member-remove/role-change, issue create/update (including multi-assignee changes), team member-add/member-remove/lead-change, and discussion replies (notifies only the parent comment's author, Telegram + Slack-mention-only, never a full-channel broadcast for a 1:1 reply).
- Message formatting: shared composer (`src/lib/notify/render.ts`, `templates.ts`) gives every notification type a consistent look — bold title, italic context line, colored status/priority indicator emoji, a footer with actor name and a link back into the app. Telegram uses `parse_mode: HTML`; Slack uses `mrkdwn` inside a colored `attachments` sidebar bar (color keyed by action type, or by target status for status-change events).
- Delivery is fire-and-forget (`Promise.allSettled`) — a Telegram/Slack outage never fails the underlying DB write.
- Every attempted send (per channel, per recipient) is written to a `NotificationLog` table, viewable at Audit log → Notifications (gated behind the `audit_log.read` grant, held by the built-in Admin role only by default).

### Due dates and reminders
- `Issue.dueDate` is a calendar day (`@db.Date`), passed around as `"YYYY-MM-DD"` and never as a moment in time. "Today" is always today in Dhaka. All date rules and wording live in `src/lib/due-dates.ts`.
- Whoever may edit an issue may set, change or remove its due date. Past dates are allowed. Changes show in the issue's history.
- An open issue is "overdue" after its day and "due soon" from three days before. Issues in a completed or cancelled status are neither.
- Boards and lists show the date as a badge, can be ordered by due date (issues without one last) and filtered by Overdue, Due soon and No due date. Collapsed cards only show dates that need attention.
- Reminders (`src/lib/notify/due-reminders.ts`) are started by `src/instrumentation.ts`, in production only. Every 10 minutes between 9:00 and 18:00 Dhaka time, the server looks for people who weren't reminded today and have issues that are overdue, or due today or tomorrow. Each gets one Inbox entry with the counts, replacing yesterday's if unread, and one Telegram message listing the issues if they linked it. Issues in projects they can't open any more are left out.
- `User.dueRemindedOn` is set before sending, so several servers never send the same reminder twice. It is put back when Telegram can't be reached, so the next check tries again.

### Login safety and audit log
- Five wrong passwords in a row lock an account for 15 minutes; during that time the right password is refused too. Every typed password goes through `checkPassword` in `src/lib/login-guard.ts`, which counts the attempt before comparing, so parallel guesses can't pass the limit. The login form gives one answer for an unknown email, a wrong password and a locked account. People who are already signed in stay signed in.
- Members shows who is locked, and anyone with `member.reset_password` can unlock them; resetting the password unlocks too.
- `User.mustChangePassword` is set for new members, after a reset, and when someone signs in with an easy password (`src/lib/passwords.ts`, which includes the seeded one). Until they choose a new one, `getCurrentUser()` returns null for them, so nothing but `/change-password` is open; only that page and `changeOwnPassword` use `getSessionUser()`.
- `AuditEvent` records sign-ins, wrong passwords, locks, password changes and resets, changes to members, roles, team members, team and project leads, and every deletion. `recordAudit` (`src/lib/audit.ts`) runs in the same transaction as the change. New actions of these kinds must record themselves; wording is in `src/lib/audit-labels.ts`. Passwords are never recorded, and contact details only as "changed", because people who read the log may not be allowed to see the member list. Entries keep names rather than links, and nothing in the app edits or deletes them.

### Errors from Server Actions
- Next.js hides the message of anything an action throws in production. So every exported action is wrapped in `reportErrors()` and throws `UserError` (`src/lib/action-result.ts`) for problems the person can act on; those come back as `{ ok: false, error }`. Anything else counts as a bug: it is logged, and the browser shows a general message.
- The browser calls actions as `await callAction(someAction(...))`, which returns the action's value or throws the message to show. Without `callAction` a problem would pass unnoticed, so `npm test` checks every call.

### Multi-assignee issues
- Issues support multiple assignees (`IssueAssignee` join table) instead of a single `assigneeId`. The New Issue dialog and the issue detail panel both use a multi-select (checkbox dropdown) with avatar-stack display. The board's "Group by Assignee" view places a card in every assignee's column.

### Project / team integrity rules
- Project names are unique per team (`@@unique([teamId, name])`), enforced both at the DB level and with a friendly pre-check error in `createProject`/`updateProject`.
- A project has exactly one lead (`Project.leadId`), who may be someone other than its creator, and any number of members. The creator (`Project.creatorId`) is never a member, even when they lead the project: they can't be added, no `ProjectMember` row is made for them, and rows from before this rule are ignored by reading members through `withoutCreator()` in `src/lib/project-members.ts`. They keep their access as the creator, and hear about the project only when they lead it or are on the issue. The lead and members must belong to the project's team; pickers offer only team members and the server rejects anyone else. Changing the lead makes the new one a project member and keeps the old one as a member, unless that is the creator. Removing someone from a team also removes them from its projects, and is refused while they lead one.
- New project and Edit project are one dialog with the same fields (`create-project-drawer.tsx`); add a field to both. What editing needs beyond the overview comes from `getProjectSetups()`. It is saved with the existing actions, so each part keeps its own permission check; parts the role doesn't allow are shown read-only. The workflow list there is in column order, with each status's share of the progress. The team can't be changed, and a status that has issues is removed in the project's settings.
- In the New Project form, the Project Lead and Members pickers are mutually exclusive: picking someone as lead removes them from the members list and vice versa (the backend still always includes the lead as an ADMIN project member under the hood, unless they created the project).
- The Team Settings "Team lead" dropdown lists every workspace user, not just existing team members (matching what the backend already allowed).

### CRUD permissions
- `src/lib/grants.ts` lists every resource, its actions and the scopes each offers. Grants are stored in `WorkspaceRole.permissions` as `resource.action:scope`. Scopes nest: Own < Member < All. For projects, Own is the user who created the project (`Project.creatorId`) and Member is any member of the project's team. The project's lead may also read and edit it, but deleting is the creator's alone unless the role grants `project.delete` as Member or All.
- `src/lib/policy.ts` turns grants into Prisma filters used for both lists and single-record checks. `authorize()` in `src/lib/auth.ts` guards every Server Action, and pages, search, reports and upload routes use the same filters. Missing or unknown grants deny.
- Settings → Roles edits grants as one expandable row per resource with a None / Own / Member / All choice for each action (a switch where only one scope exists) and a sentence explaining it (wording in `src/lib/grant-labels.ts`), with Viewer, Member, Manager and Admin presets (`src/lib/grants.ts`). Acting on something needs the matching read, so `setGrant` widens or narrows reads and what depends on them together, and the server fills in missing reads again. Options beyond the editor's own access are disabled, and refused by the server. The built-in Admin role can't be changed, and a change that would leave nobody able to manage members and roles is refused (`src/lib/access-managers.ts`).
- Buttons and fields are shown from flags the server works out with the same policy filters (`canEdit`, `canDelete`, `canCreateIssue`, `statusAccess()` and so on). They are a convenience only; the Server Actions decide.
- Older permission keys (such as `manage_teams`) no longer decide access; they stay in the `permissions` column so the previous app version can be restored. Run the backfill before deploying this version, or nobody has access.
- Assignees must be in the project's team, and an issue's milestone and cycle must belong to its project and team. Someone who can manage members and roles must always remain.
- `npm test` covers every action, scope and relationship, and fails when a new Server Action has no permission check. `tests/matrix.test.ts` calls the real Server Actions as each preset role and each kind of person, against a table written out by hand; update that table when the agreed rules change.
- `npm run db:backfill` (dry run) reports how existing roles, users and projects will change and writes `backfill-plan.json` for review; `npm run db:backfill -- --apply backfill-plan.json` writes only what the reviewed plan says. Old permission keys are kept.

### Project statuses (database driven)
- Project statuses live in a `ProjectStatus` table (name, hex color, category, position, isDefault) instead of a hardcoded list. The table is seeded with Backlog / Planned / Active / Completed / Cancelled the first time it is read while empty.
- Settings → Projects → Statuses: everyone can view the lifecycle; users whose role has the `project_status` grants (built-in Admin) can create, edit (name / color / category), reorder, set the default, and delete statuses.
- `Project.status` still stores the status name. Renaming a status updates every project on it; deleting a status that is in use requires choosing a replacement status, and the default status cannot be deleted.
- The category (backlog / planned / started / completed / canceled) sets the icon shape; the color is used for the icon, the project header selector, filters, and roadmap bars. New projects get the default status; drafts get the first backlog-category status.

### Issue statuses (preset library + per-project workflows)
- `IssueStatusPreset` is a workspace library of issue statuses (name, color, category, order, "preselected for new projects"). Seeded with Backlog, Todo, In Progress, In Review, Testing, Blocked, Done, Cancelled; the five classic ones are preselected.
- Each project's workflow is `IssueStatus` rows linked to presets (`presetId`), with the project's own column order and default status, so the number of statuses varies per project. `Issue.status` stores the status name.
- Changes need the `issue_status` grants (built-in Admin only by default), managed at Settings → Projects → Statuses: **Project workflows** (pick a project; add a preset, drag to reorder, ★ default, remove with issues moved to another status), **Status presets** (create, rename/recolor — carried to every project using it and to their issues —, reorder, toggle "New projects", delete when unused) and **Project lifecycle** (project statuses). A project's own settings page has the same workflow editor, and users with those grants can reorder/remove/add columns from the project board (column "…" menu and "Add status" from presets). `/settings/issues/statuses` redirects to the new page.
- Creating a project includes an "Issue workflow" picker (preselected presets ticked, ★ default); `createProject` creates the workflow rows with the project.
- Boards spanning projects (My Issues, team, cycle, views) show the merged status names of the projects involved and are read-only for workflow changes. Cycles and projects count progress the same way (see Progress).
- Code: presets and "add to project" in `src/actions/issue-status-presets.ts`; reorder/default/remove within a project in `src/actions/statuses.ts`; UI in `src/components/settings/issue-workflow.tsx`; client access via `IssueStatusesProvider` / `ProjectIssueStatusesProvider`.

### Project creation
- Creating projects (including drafts) requires the `project.create` grant for the team, held by the built-in Admin role only by default. `createProject` checks it before anything else, and the sidebar "+ Project" button and the Projects page "New project" button are hidden for everyone else.

### Draft projects
- A draft can be opened by its creator, its lead, the members added to it, and roles whose scope is All. The rule is in `projectsInScope()` in `src/lib/policy.ts`, so it also covers its issues, comments, files, search, reports and Inbox entries.
- Drafts are listed on the Projects page with a badge, and never on roadmaps. Whoever may edit one can publish it (`publishProject`); there is no way back.
- `dispatchNotification()` keeps drafts out of the shared Slack channel and only tells people who are in the project. Issues in a draft can only be assigned to those people.

### Search
- `/api/search` ignores capital letters in issue titles, IDs and descriptions, and in project names. PostgreSQL needs `mode: "insensitive"` for this. The search window shows what the server returns and must not filter it again (`shouldFilter={false}`).

### Issue permissions
- Creating issues needs `issue.create`: by default, any member of the project's team.
- Editing an issue (all fields, including status changes from the board) is allowed for: roles with `issue.update` as All, team members whose role has it as Member, the project lead, the leader of the project's team, and the issue's creator — but the creator loses edit rights once anyone else has posted in the issue's discussion. Moving issues in and out of cycles additionally stays open to whoever may edit the cycle. Enforced in `updateIssue` via `getIssueEditAccess`; the issue panel shows a lock notice and disables editing for everyone else.

### Export
- Boards offer Excel, CSV and Print / PDF, reports Excel and CSV (they already had Print / PDF). The menu is `src/components/shared/export-menu.tsx`; `DataTable` shows it when given `exportAs`.
- Files are made in the browser by `src/lib/export.ts` from the rows the page already has, after its search, filters and order. There is no export route, so there are no extra permissions to check; don't add columns the page's viewers may not see.
- The Excel file is written without a library. Text is stored as text, and CSV cells that start like a formula get an apostrophe, so nothing typed into an issue can run in Excel.

### Progress
- All of it is in `src/lib/project-status.ts`, and every place that shows progress goes through it: `issueStanding()` for one issue, `progressOf()` and `percentDone()` for several (projects, milestones, cycles, Dashboard, report). Only what people set is stored, never a result.
- Not started is 0% and completed 100%, always. For an issue in progress the first that is set decides: `Issue.progress`, the average of its subtasks, `IssueStatus.progress`, or an automatic share (`issueShares()`). All three columns are 0 to 99, null for automatic.
- `Issue.progress` is kept between "started" statuses and dropped by any other change of status (`saveIssue`). Changing it needs the same rights as any field of the issue. On its own it goes to the Inbox, not to chat.
- `IssueStatus.progress` belongs to the project (`setIssueStatusProgress`, `issue_status.update`). `IssueStatusPreset.progress` is copied when a project adds the status; unlike a preset's name and color, a later change doesn't reach projects.
- A parent and its subtasks each count as one issue in a project's total.

### Milestones
- An issue can be in one milestone of its own project (`Issue.milestoneId`; `assertIssueLinks` checks it). It is set in the New issue dialog, the issue's properties (`milestone-select.tsx`) and bulk edits on a project's board. Deleting a milestone leaves its issues without one.
- The list beside a project's board shows each milestone's progress, worked out by `progressOf()` like a project's. Selecting one filters the board; the two share the filter through `src/components/board/milestone-filter.tsx`.
- Boards filter and group by milestone name, since boards with several projects have no shared milestones. A saved filter keeps the names, so renaming a milestone doesn't reach it.

### Saved filters
- "Saved" on any board keeps its search, filters, group, order and layout under a name. A saved filter belongs to one person and works on every board; there is no permission for it and no sharing. The menu is `src/components/board/saved-filters.tsx`, the actions are in `src/actions/saved-filters.ts`.
- `BoardSetup` in `src/lib/saved-filters.ts` describes how a board is set up. Something new to filter by must be added there, to `readSetup()`, and to the board's `applySetup()`. `readSetup()` drops what it doesn't know, so older saved filters keep working.
- Saving under a name that exists replaces that filter. Labels are in a column of their own so that renaming a label can reach them.

### Dashboard
- `/dashboard` shows how many open issues the signed-in person has, by priority too, and which of those need attention (overdue, due soon, blocked, or over their time limit). For the published projects they can see, it shows the progress of the unfinished ones and how many issues were created and closed in each of the last 8 weeks. The numbers come from `src/lib/dashboard.ts`, worked out on each visit with the same rules as the badges on boards.
- Each card can be moved (drag its title), resized (drag its right edge, or pick a width from Full to 1/4) and collapsed; the card's menu does the moving and resizing for the keyboard and touch screens. The arrangement is kept per person in a browser cookie, not in the database, so the server draws it straight away but it doesn't follow someone to another browser (`src/lib/dashboard-layout.ts`). What is inside a card uses container queries, so it fits the card and not the window.
- Progress has three parts: completed, in progress (statuses in the "started" category) and not started. Cancelled issues don't count, but are named beside it. How it is worked out is under Progress. Weeks run from Sunday to Saturday in Dhaka time. An issue counts as closed in the week of its last status change, and only while it is still closed; deleted issues don't count.
- The charts are plain HTML in `src/components/dashboard/`, without a chart library. Their colors (`--chart-*` in `globals.css`) were checked for color blindness in light and dark mode, so they don't follow the accent color.
- Everything that counts issues opens those issues. What is about the person goes to My Issues (`/my-issues?show=open`, `attention`, `overdue`, `soon`, `blocked` or `quiet`, or `?priority=High`). What is about projects goes to `/views`: `?show=done`, `started`, `waiting`, `overdue` or `blocked`, with `&project=<id>` for one project, or `?created=<first day>` or `?closed=<first day>` for a week. `getIssueScope()` in `src/lib/dashboard.ts` counts with the same code as the Dashboard, so the numbers match; keep it that way. The page then says what it shows, with a link to show all issues. People still land in the Inbox after signing in.

### Subtasks and blockers
- `Issue.parentId` makes an issue a subtask. Subtasks go one level deep and stay in their parent's project; otherwise they are ordinary issues, on boards, in reports and in cycles. `IssueBlock` says which issue waits for which, across projects, never in a circle. The rules are in `src/lib/issue-links.ts`; `lockLinks()` must come first in any transaction that changes links.
- They only inform: a blocked issue, or one with open subtasks, can still be closed. "Blocked" counts open blockers, and closed issues are never blocked.
- Adding a new subtask needs `issue.create`. Making an existing issue a subtask, and changing what blocks an issue, needs the right to edit that issue. Blockers are changed one at a time (`addBlockerId`, `removeBlockerId` in `updateIssue`), so people don't overwrite each other.
- `getIssueLinks()` gives only the ID, and whether it's closed, of linked issues the viewer can't open.
- Deleting an issue keeps its subtasks as separate issues; restoring it puts back the links that are still possible.

### Trash
- Deleting an issue moves it out of `Issue` into `TrashedIssue`, whole, as JSON: its fields, assignees, activity, comments and views (`src/lib/trash.ts`). So queries on issues never need to leave out deleted ones. Projects, comments and everything else are still deleted for good.
- Whoever may delete an issue may also restore it or delete it for good (`trashWhere` in `src/lib/policy.ts`); for the Own scope that is what they deleted, and projects or teams they lead.
- Restoring keeps ids and dates. Links to things deleted in the meantime are dropped, an unknown status becomes the project's default, and Inbox entries don't come back. A new relation on `Issue` must be added to `WHOLE_ISSUE` and to the restore; `tests/trash.test.ts` fails until that is done.
- Uploaded files stay until the issue is deleted for good. In production `src/instrumentation.ts` empties what is older than 30 days (`TRASH_DAYS`), every hour. Deleting a project takes its trash with it.

### Bulk edits
- "Select" on any board or list lets people tick issues they may edit and change status, priority, due date, one assignee or one label for all of them. The UI is `src/components/board/bulk-edit-bar.tsx` and `selectable-issue.tsx`; types and the limit of 100 are in `src/lib/bulk-edit.ts`.
- `updateIssues` checks and saves each issue on its own through `saveIssue()`, the same code as `updateIssue`, so permissions, history and rules can't differ. It returns which issues changed, already matched, or were refused and why; it only fails as a whole when every issue was refused.
- Assignees and labels are added or removed, never replaced. `getBulkAssignees` lists people who can be assigned to every selected issue.
- Inbox entries are written for each issue; chat gets one message per project (`only` in `dispatchNotification()`).

### Issue attachments and priority colors
- Issue attachments are uploaded to `public/uploads/issues/` and stored as JSON on `Issue.attachments`; cards show an image cover — a slideshow with arrows, dots and a counter when there are several images — and a preview dialog (images + PDFs), and the issue detail panel stages attachment/description edits until "Save changes" is pressed.
- Priorities have distinct colors (Urgent red, High orange, Medium amber, Low blue) via `PRIORITY_STYLES` in `priority-icon.tsx`.

### UI
- Default theme is light (was dark); the login page is a professional split-screen design (blue gradient brand panel + clean sign-in card), with the old demo-credentials box removed.
- The issue detail dialog (`?issue=<id>` on a project page) is a wide two-pane modal: breadcrumb header (project › issue id, Delete with confirmation, close), content column (title, description and attachments, saved with Save changes, and Discussion/Activity tabs) and a Properties panel (status, priority, assignees, labels, team, created). Closing — Esc, outside click, ✕ or the breadcrumb — returns to the board and asks first if there are unsaved edits. All dialogs share a translucent scrim (dimmed, lightly blurred, desaturated) so the page stays as context without competing with the dialog.
- Issue cards have a Timeline button (calendar-clock icon, next to the discussion count) that opens a dialog with a summary (current status/priority/assignees, age, time in current status, status-change and comment counts, contributors), a status-journey bar showing time spent in each status, filter tabs (All / Status / Comments / Assignment / Edits) and the full history, oldest first and grouped by day with before→after chips, assignee/label/attachment diffs, quoted comments and relative times: creation, every field change (status, priority, assignees, labels, milestone, cycle, title, description, attachments) and comment events. It loads on demand via `getIssueTimeline` in `src/actions/issues.ts` (checks project access, resolves user/milestone/cycle names). The attachment-count button was removed from cards.
- Login failures show inline on the login form ("Incorrect email or password", etc.) instead of the raw API response: the form posts with fetch and `Accept: application/json`; without JavaScript the route redirects to `/login?error=<code>`. Messages live in `src/lib/login-errors.ts`.
- Board issue cards load collapsed to a single line; each card's chevron expands it, and the board toolbar has Expand all / Collapse all. The set of expanded cards is a per-viewer preference in `localStorage` (`taskcraft.expandedIssues`, `src/hooks/use-collapsed-issues.ts`), shared across boards and tabs.
- The sidebar is collapsible (icon-only rail, ~56px, state persisted in `localStorage`) via a toggle button next to the logo.
