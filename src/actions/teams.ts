"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { changedFields, recordAudit } from "@/lib/audit";
import { authorize } from "@/lib/auth";
import { dispatchNotification, teamRecipients, appUrl } from "@/lib/notify";
import { pickFields } from "@/lib/utils";
import { teamMemberAddedMessage, teamMemberRemovedMessage, teamLeadChangedMessage } from "@/lib/notify/templates";
import { UserError, reportErrors } from "@/lib/action-result";

export const createTeam = reportErrors(async function (input: {
  name: string;
  identifier: string;
  timezone: string;
  isPrivate: boolean;
  icon: string;
  color: string;
  leadId?: string | null;
  cloneFromTeamId?: string | null;
}) {
  const user = await authorize({ action: "team.create" });
  // Cloning copies a team's member list, so it must be a team they can see.
  if (input.cloneFromTeamId) await authorize({ action: "team.read", teamId: input.cloneFromTeamId });

  const name = input.name.trim();
  const identifier = input.identifier.trim().toUpperCase();
  const leadId = input.leadId || user.id;

  if (!name) throw new UserError("Team name is required");
  if (!/^[A-Z0-9]{2,4}$/.test(identifier)) {
    throw new UserError("Identifier must be 2-4 uppercase letters/numbers");
  }

  const existing = await prisma.team.findUnique({ where: { identifier } });
  if (existing) throw new UserError(`Identifier "${identifier}" is already in use`);

  const lead = await prisma.user.findUnique({ where: { id: leadId } });
  if (!lead) throw new UserError("Team lead not found");

  const memberIds = new Set([user.id, leadId]);
  const team = await prisma.$transaction(async (tx) => {
    const created = await tx.team.create({
      data: {
        name,
        identifier,
        timezone: input.timezone,
        isPrivate: input.isPrivate,
        icon: input.icon,
        color: input.color,
        leadId,
        members: {
          create: Array.from(memberIds).map((id) => ({ userId: id, role: id === leadId ? "ADMIN" : "MEMBER" })),
        },
      },
    });
    await recordAudit({ action: "team.created", actor: user, target: created, changes: [{ field: "lead", to: lead.name }] }, tx);
    return created;
  });

  if (input.cloneFromTeamId) {
    const source = await prisma.team.findUnique({
      where: { id: input.cloneFromTeamId },
      include: { members: true },
    });
    if (source) {
      await prisma.teamMember.createMany({
        data: source.members
          .filter((m) => !memberIds.has(m.userId))
          .map((m) => ({ teamId: team.id, userId: m.userId, role: m.role })),
      });
    }
  }

  revalidatePath("/", "layout");
  return team;
});

const TEAM_EDITABLE_FIELDS = ["name", "timezone", "isPrivate", "icon", "color", "leadId"] as const;

export const updateTeam = reportErrors(async function (
  teamId: string,
  input: { name?: string; timezone?: string; isPrivate?: boolean; icon?: string; color?: string; leadId?: string },
) {
  const actor = await authorize({ action: "team.update", teamId });
  input = pickFields(input, TEAM_EDITABLE_FIELDS);
  const before = await prisma.team.findUnique({
    where: { id: teamId },
    select: { name: true, isPrivate: true, leadId: true, lead: { select: { name: true } } },
  });
  if (!before) throw new UserError("Team not found");

  const newLead =
    input.leadId && input.leadId !== before.leadId
      ? await prisma.user.findUnique({ where: { id: input.leadId }, select: { name: true } })
      : null;
  if (input.leadId && input.leadId !== before.leadId) {
    // A new lead joins the team, so this needs the right to add members too.
    await authorize({ action: "team.manage_members", teamId });
    await prisma.teamMember.upsert({
      where: { teamId_userId: { teamId, userId: input.leadId } },
      create: { teamId, userId: input.leadId, role: "ADMIN" },
      update: {},
    });
  }
  const describe = (name: string, isPrivate: boolean, lead?: string) => ({ name, visibility: isPrivate ? "private" : "public", lead });
  const changes = changedFields(
    describe(before.name, before.isPrivate, before.lead?.name),
    describe(input.name ?? before.name, input.isPrivate ?? before.isPrivate, newLead?.name ?? before.lead?.name),
  );
  const [team] = await prisma.$transaction([
    prisma.team.update({ where: { id: teamId }, data: input }),
    ...(changes.length > 0 ? [recordAudit({ action: "team.updated", actor, target: { id: teamId, name: input.name ?? before.name }, changes })] : []),
  ]);
  revalidatePath("/", "layout");

  if (input.leadId && input.leadId !== before.leadId) {
    const recipients = await teamRecipients(teamId);
    if (recipients.length > 0) {
      await dispatchNotification(
        recipients,
        teamLeadChangedMessage({
          teamName: team.name,
          fromName: before.lead?.name ?? "Unassigned",
          toName: newLead?.name ?? "Unknown",
          actorName: actor.name,
          url: appUrl(`/teams/${teamId}/settings`),
        }),
        {
          event: "team_lead_changed",
          actorId: actor.id,
          inbox: (userId) => ({
            kind: "project",
            text: userId === input.leadId ? "made you the lead of" : `made ${newLead?.name ?? "someone"} the lead of`,
            subject: team.name,
            href: `/teams/${teamId}/issues`,
          }),
        },
      );
    }
  }

  return team;
});

export const addTeamMember = reportErrors(async function (teamId: string, userId: string) {
  const actor = await authorize({ action: "team.manage_members", teamId });
  const [team, addedUser, already] = await Promise.all([
    prisma.team.findUnique({ where: { id: teamId }, select: { name: true } }),
    prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
    prisma.teamMember.count({ where: { teamId, userId } }),
  ]);
  const [member] = await prisma.$transaction([
    prisma.teamMember.upsert({
      where: { teamId_userId: { teamId, userId } },
      create: { teamId, userId },
      update: {},
    }),
    ...(team && addedUser && already === 0
      ? [recordAudit({ action: "team.member_added", actor, target: { id: userId, name: addedUser.name }, changes: [{ field: "team", to: team.name }] })]
      : []),
  ]);
  revalidatePath(`/teams/${teamId}/settings`);

  if (team) {
    const recipients = await teamRecipients(teamId);
    if (recipients.length > 0) {
      await dispatchNotification(
        recipients,
        teamMemberAddedMessage({
          memberName: addedUser?.name ?? "Someone",
          teamName: team.name,
          actorName: actor.name,
          url: appUrl(`/teams/${teamId}/settings`),
        }),
        {
          event: "team_member_added",
          actorId: actor.id,
          inbox: (id) => ({
            kind: "project",
            text: `added ${id === userId ? "you" : (addedUser?.name ?? "someone")} to the team`,
            subject: team.name,
            href: `/teams/${teamId}/issues`,
          }),
        },
      );
    }
  }

  return member;
});

export const removeTeamMember = reportErrors(async function (teamId: string, userId: string) {
  const actor = await authorize({ action: "team.manage_members", teamId });
  if (actor?.id === userId) throw new UserError("You can't remove yourself from a team.");
  const team = await prisma.team.findUnique({ where: { id: teamId }, select: { leadId: true, name: true } });
  if (team?.leadId === userId) throw new UserError("Can't remove the team lead. Assign a new lead first.");
  const leads = await prisma.project.findMany({ where: { teamId, leadId: userId }, select: { name: true } });
  if (leads.length > 0) {
    throw new UserError(`They lead ${leads.map((p) => p.name).join(", ")}. Assign a new project lead first.`);
  }

  const recipients = await teamRecipients(teamId);
  const removed = await prisma.teamMember.findUnique({
    where: { teamId_userId: { teamId, userId } },
    select: { user: { select: { name: true } } },
  });

  // Project members must be in the team, so leaving it also leaves its projects.
  await prisma.$transaction([
    prisma.projectMember.deleteMany({ where: { userId, project: { teamId } } }),
    prisma.teamMember.deleteMany({ where: { teamId, userId } }),
    ...(team && removed
      ? [recordAudit({ action: "team.member_removed", actor, target: { id: userId, name: removed.user.name }, changes: [{ field: "team", from: team.name }] })]
      : []),
  ]);
  revalidatePath(`/teams/${teamId}/settings`);

  if (team && recipients.length > 0) {
    await dispatchNotification(
      recipients,
      teamMemberRemovedMessage({
        memberName: removed?.user.name ?? "A member",
        teamName: team.name,
        actorName: actor.name,
        url: appUrl(`/teams/${teamId}/settings`),
      }),
      {
        event: "team_member_removed",
        actorId: actor.id,
        inbox: (id) => ({
          kind: "project",
          text: `removed ${id === userId ? "you" : (removed?.user.name ?? "a member")} from the team`,
          subject: team.name,
          href: id === userId ? null : `/teams/${teamId}/issues`,
        }),
      },
    );
  }
});
