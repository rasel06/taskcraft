import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser, canAccessProject } from "@/lib/auth";
import { parseIssueAttachments } from "@/lib/attachments";
import { readUpload } from "@/lib/private-uploads";

export async function GET(
  _request: Request,
  {
    params,
  }: {
    params: Promise<{
      issueId: string;
      filename: string;
    }>;
  },
) {
  const user = await getCurrentUser();

  if (!user) {
    return new NextResponse("Unauthorized", {
      status: 401,
    });
  }

  const { issueId, filename } = await params;

  const issue = await prisma.issue.findUnique({
    where: {
      id: issueId,
    },
    select: {
      projectId: true,
      attachments: true,
    },
  });

  if (!issue) {
    return new NextResponse("Not Found", {
      status: 404,
    });
  }

  const allowed = await canAccessProject(issue.projectId, user);

  if (!allowed) {
    return new NextResponse("Forbidden", {
      status: 403,
    });
  }

  const attachments = parseIssueAttachments(issue.attachments);

  const attachment = attachments.find(
    (item) =>
      item.url.startsWith("issues/") && item.url === `issues/${filename}`,
  );

  if (!attachment) {
    return new NextResponse("Not Found", {
      status: 404,
    });
  }

  try {
    const file = await readUpload(attachment.url);

    return new NextResponse(file, {
      status: 200,
      headers: {
        "Content-Type": attachment.fileType || "application/octet-stream",

        "Content-Length": String(file.length),

        "Content-Disposition": `inline; filename="${encodeURIComponent(
          attachment.fileName,
        )}"`,

        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    console.error("Failed to read issue attachment:", error);

    return new NextResponse("File not found", {
      status: 404,
    });
  }
}
