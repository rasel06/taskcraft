import { UserError } from "@/lib/action-result";
import { MAX_LABEL_LENGTH, sameName } from "@/lib/labels";
import { prisma } from "@/lib/prisma";

// The label names to store: tidied, without doubles, and spelled like the
// shared label when there is one.
export async function cleanLabels(input: string[]): Promise<string> {
  if (!Array.isArray(input)) throw new UserError("Pick valid labels");
  const names = input.flatMap((name) => String(name).split(",")).map((name) => name.trim()).filter(Boolean);
  if (names.some((name) => name.length > MAX_LABEL_LENGTH)) throw new UserError(`Labels must be ${MAX_LABEL_LENGTH} characters or fewer`);
  if (names.length === 0) return "";
  const shared = await prisma.issueLabel.findMany({ select: { name: true } });
  const spelled = names.map((name) => shared.find((s) => sameName(s.name, name))?.name ?? name);
  return spelled.filter((name, i) => spelled.findIndex((other) => sameName(other, name)) === i).join(",");
}
