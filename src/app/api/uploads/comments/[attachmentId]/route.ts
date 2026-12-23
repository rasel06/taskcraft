import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { isAllowed } from "@/lib/policy";
import { readUpload } from "@/lib/private-uploads";
import { attachmentResponse } from "@/lib/attachment-response";

export async function GET(
  _request: Request,
  {
    params,
  }: {
    params: Promise<{
      attachmentId: string;
    }>;
  },
) {
  const user = await getCurrentUser();

  if (!user) {
    return new NextResponse("Unauthorized", {
      status: 401,
    });
  }

  const { attachmentId } = await params;

  const attachment = await prisma.issueCommentAttachment.findUnique({
    where: {
      id: attachmentId,
    },
    include: {
      comment: {
        select: {
          issue: {
            select: {
              projectId: true,
            },
          },
        },
      },
    },
  });

  if (!attachment) {
    return new NextResponse("Not Found", {
      status: 404,
    });
  }

  const allowed = await isAllowed(user, {
    action: "project.read",
    projectId: attachment.comment.issue.projectId,
  });

  if (!allowed) {
    return new NextResponse("Forbidden", {
      status: 403,
    });
  }

  try {
    const file = await readUpload(attachment.url);

    return attachmentResponse(file, attachment);
  } catch (error) {
    console.error("Failed to read comment attachment:", error);

    return new NextResponse("File not found", {
      status: 404,
    });
  }
}
