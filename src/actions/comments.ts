"use server";

import { writeFile, mkdir } from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { authorize, getCurrentUser } from "@/lib/auth";
import { projectWhere } from "@/lib/policy";
import { isAllowedAttachment, MAX_ATTACHMENT_SIZE } from "@/lib/attachments";
import { dispatchNotification, singleRecipient, appUrl } from "@/lib/notify";
import { commentReplyMessage } from "@/lib/notify/templates";
import { deleteUpload } from "@/lib/private-uploads";
import { assertUnclaimedUploads } from "@/lib/attachment-claims";
import { UserError, reportErrors } from "@/lib/action-result";

const commentUserSelect = {
  select: { id: true, name: true, avatarUrl: true },
} as const;
const commentInclude = { user: commentUserSelect, attachments: true } as const;

export interface CommentAttachmentInput {
  fileName: string;
  fileType: string;
  fileSize: number;
  url: string;
}

function snippet(body: string, max = 60) {
  return body.length > max ? `${body.slice(0, max)}…` : body;
}

function activitySnippet(body: string, attachmentCount: number) {
  const text = body.trim();
  if (text) return snippet(text);
  if (attachmentCount > 0)
    return `[${attachmentCount} attachment${attachmentCount === 1 ? "" : "s"}]`;
  return "";
}

async function requireCommentAccess(issueId: string) {
  const user = await authorize({ action: "comment.create", issueId });
  const issue = await prisma.issue.findUniqueOrThrow({
    where: { id: issueId },
    select: { projectId: true },
  });
  return { user, projectId: issue.projectId };
}

export const uploadCommentAttachment = reportErrors(async function (
  issueId: string,
  formData: FormData,
): Promise<CommentAttachmentInput> {
  await requireCommentAccess(issueId);

  const file = formData.get("file");
  if (!(file instanceof File)) throw new UserError("No file provided");
  if (file.size === 0) throw new UserError("File is empty");
  if (file.size > MAX_ATTACHMENT_SIZE)
    throw new UserError("File is too large (max 10MB)");
  if (!isAllowedAttachment(file.name)) throw new UserError("Unsupported file type");

  const bytes = Buffer.from(await file.arrayBuffer());
  const ext = path.extname(file.name).toLowerCase();
  const storedName = `${randomUUID()}${ext}`;
  const UPLOAD_DIR = process.env.UPLOAD_DIR ?? "/app/uploads";
  const uploadDir = path.join(UPLOAD_DIR, "comments");
  await mkdir(uploadDir, { recursive: true });
  await writeFile(path.join(uploadDir, storedName), bytes);

  return {
    fileName: file.name,
    fileType: file.type || "application/octet-stream",
    fileSize: file.size,
    url: `comments/${storedName}`,
  };
});

export const addComment = reportErrors(async function (
  issueId: string,
  body: string,
  parentId?: string | null,
  attachments?: CommentAttachmentInput[],
) {
  const text = body.trim();
  if (!text && !(attachments && attachments.length > 0))
    throw new UserError("Comment can't be empty");
  const { user, projectId } = await requireCommentAccess(issueId);
  await assertUnclaimedUploads("comments", (attachments ?? []).map((a) => a.url));

  let resolvedParentId: string | null = null;
  let parent: { id: string; user: { id: string; name: string } | null } | null =
    null;
  if (parentId) {
    const parentComment = await prisma.issueComment.findUnique({
      where: { id: parentId },
      select: {
        id: true,
        issueId: true,
        parentId: true,
        user: { select: { id: true, name: true } },
      },
    });
    if (!parentComment || parentComment.issueId !== issueId)
      throw new UserError("Comment not found");
    // Flatten reply chains to a single level: always attach under the top-level comment.
    resolvedParentId = parentComment.parentId ?? parentComment.id;
    parent = parentComment.parentId
      ? await prisma.issueComment.findUnique({
          where: { id: parentComment.parentId },
          select: { id: true, user: { select: { id: true, name: true } } },
        })
      : parentComment;
  }

  const comment = await prisma.$transaction(async (tx) => {
    const created = await tx.issueComment.create({
      data: {
        issueId,
        userId: user.id,
        body: text,
        parentId: resolvedParentId,
        attachments: attachments?.length
          ? {
              create: attachments.map(({ fileName, fileType, fileSize, url }) => ({ fileName, fileType, fileSize, url })),
            }
          : undefined,
      },
      include: commentInclude,
    });
    const activityText = activitySnippet(text, attachments?.length ?? 0);
    await tx.issueActivity.create({
      data: resolvedParentId
        ? {
            issueId,
            field: "comment_reply",
            fromValue: parent?.user?.name ?? null,
            toValue: activityText,
            userId: user.id,
          }
        : {
            issueId,
            field: "comment",
            fromValue: null,
            toValue: activityText,
            userId: user.id,
          },
    });
    await tx.issueLastView.upsert({
      where: { issueId_userId: { issueId, userId: user.id } },
      create: { issueId, userId: user.id },
      update: { viewedAt: new Date() },
    });
    return created;
  });

  revalidatePath("/", "layout");

  const [issue, thread, owner] = await Promise.all([
    prisma.issue.findUnique({ where: { id: issueId }, select: { title: true, creatorId: true, assignees: { select: { userId: true } } } }),
    resolvedParentId
      ? prisma.issueComment.findMany({ where: { parentId: resolvedParentId }, distinct: ["userId"], select: { userId: true } })
      : [],
    // In chat, a reply only goes to whoever it answers.
    singleRecipient(parent?.user?.id !== user.id ? parent?.user?.id : null),
  ]);
  if (issue) {
    await dispatchNotification(
      owner ? [owner] : [],
      commentReplyMessage({
        actorName: user.name,
        issueId,
        snippet: snippet(text || "[attachment]"),
        url: appUrl(`/projects/${projectId}?issue=${issueId}&view=discussion`),
      }),
      {
        event: "comment_reply",
        issueId,
        commentId: comment.id,
        projectId,
        actorId: user.id,
        // Never to the person who wrote it.
        inboxOnly: [issue.creatorId, ...issue.assignees.map((a) => a.userId), ...thread.map((c) => c.userId)].filter((id) => id !== user.id),
        inbox: (userId) => ({
          kind: "comment",
          text: userId === owner?.id ? "replied to you on" : resolvedParentId ? "replied on" : "commented on",
          subject: `${issueId} ${issue.title}`,
          body: snippet(text || "[attachment]"),
          href: `/projects/${projectId}?issue=${encodeURIComponent(issueId)}&view=discussion`,
        }),
      },
      { slackMentionOnly: true },
    );
  }

  return comment;
});

export const updateComment = reportErrors(async function (commentId: string, body: string) {
  const text = body.trim();
  if (!text) throw new UserError("Comment can't be empty");

  const user = await authorize({ action: "comment.update", commentId });

  const existing = await prisma.issueComment.findUnique({
    where: { id: commentId },
  });
  if (!existing) throw new UserError("Comment not found");
  if (existing.body === text) return existing;

  const comment = await prisma.$transaction(async (tx) => {
    const updated = await tx.issueComment.update({
      where: { id: commentId },
      data: { body: text },
      include: commentInclude,
    });
    await tx.issueActivity.create({
      data: {
        issueId: existing.issueId,
        field: "comment_edited",
        fromValue: snippet(existing.body),
        toValue: snippet(text),
        userId: user.id,
      },
    });
    return updated;
  });

  revalidatePath("/", "layout");
  return comment;
});

export const deleteComment = reportErrors(async function (commentId: string) {
  const user = await authorize({ action: "comment.delete", commentId });

  const existing = await prisma.issueComment.findUnique({
    where: { id: commentId },
    include: {
      user: { select: { name: true } },
      attachments: {
        select: {
          url: true,
        },
      },
      // Replies are deleted along with the comment, so their files go too.
      replies: { select: { attachments: { select: { url: true } } } },
    },
  });

  if (!existing) throw new UserError("Comment not found");

  const files = [...existing.attachments, ...existing.replies.flatMap((reply) => reply.attachments)];

  await prisma.$transaction(async (tx) => {
    await tx.issueComment.delete({
      where: { id: commentId },
    });

    await tx.issueActivity.create({
      data: {
        issueId: existing.issueId,
        field: "comment_deleted",
        fromValue: snippet(existing.body),
        toValue: null,
        userId: user.id,
      },
    });

    await recordAudit(
      {
        action: "comment.deleted",
        actor: user,
        target: { id: commentId, name: `Comment on ${existing.issueId}` },
        changes: [{ field: "written by", from: existing.user?.name }, { field: "replies", from: String(existing.replies.length) }],
      },
      tx,
    );
  });

  await Promise.all(files.map((file) => deleteUpload(file.url)));

  revalidatePath("/", "layout");
});

export async function markIssueViewed(issueId: string) {
  const user = await getCurrentUser();
  if (!user) return;
  const visible = await prisma.issue.count({ where: { id: issueId, project: projectWhere(user, "project.read") } });
  if (visible === 0) return;
  await prisma.issueLastView.upsert({
    where: { issueId_userId: { issueId, userId: user.id } },
    create: { issueId, userId: user.id },
    update: { viewedAt: new Date() },
  });
  // Seeing the issue also settles what the Inbox says about it.
  await prisma.notification.updateMany({ where: { userId: user.id, issueId, readAt: null }, data: { readAt: new Date() } });
}
