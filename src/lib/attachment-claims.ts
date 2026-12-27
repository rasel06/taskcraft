import { prisma } from "@/lib/prisma";
import { isAllowedAttachment } from "@/lib/attachments";
import { UserError } from "@/lib/action-result";

const STORED_NAME_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.[a-z0-9]+$/;

// Attachment paths come back from the browser after an upload, and deleting a
// comment or issue attachment also deletes its file. So a path may only be
// attached when it looks like one of our own uploads of that kind and nothing
// else uses it yet; otherwise someone could attach, then delete, another
// person's file.
export async function assertUnclaimedUploads(kind: "issues" | "comments", urls: string[]) {
  if (urls.length === 0) return;

  const prefix = `${kind}/`;
  const valid = urls.every(
    (url) =>
      typeof url === "string" &&
      url.startsWith(prefix) &&
      STORED_NAME_RE.test(url.slice(prefix.length)) &&
      isAllowedAttachment(url),
  );
  if (!valid || new Set(urls).size !== urls.length) throw new UserError("Invalid attachment");

  const used =
    kind === "comments"
      ? await prisma.issueCommentAttachment.count({ where: { url: { in: urls } } })
      : await prisma.issue.count({ where: { OR: urls.map((url) => ({ attachments: { contains: url } })) } });
  // An issue in the trash still needs its files.
  const trashed = await prisma.trashedIssue.count({ where: { OR: urls.map((url) => ({ files: { contains: url } })) } });
  if (used + trashed > 0) throw new UserError("This attachment is already in use");
}
