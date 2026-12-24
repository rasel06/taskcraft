import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

// Production runs on PostgreSQL; `npm run db:sqlite` sets up SQLite for local use.
export const isSqlite = (process.env.DATABASE_URL ?? "").startsWith("file:");

// A filter for text containing `text`, ignoring case. SQLite has no `mode`
// option, and already ignores the case of ASCII letters.
export function containsText(text: string): { contains: string; mode?: "insensitive" } {
  return isSqlite ? { contains: text } : { contains: text, mode: "insensitive" };
}
