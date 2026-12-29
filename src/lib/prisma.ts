import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
  isSqlite: boolean | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });

const urlIsSqlite = (process.env.DATABASE_URL ?? "").startsWith("file:");

// Production runs on PostgreSQL; `npm run db:sqlite` sets up SQLite for local use.
// `next dev` reloads .env but keeps the open client, so the database type is
// kept with the client: a changed DATABASE_URL only counts after a restart.
export const isSqlite = globalForPrisma.isSqlite ?? urlIsSqlite;

if (isSqlite !== urlIsSqlite) {
  console.warn("DATABASE_URL now points to another type of database. Run `npx prisma generate` (PostgreSQL) or `npm run db:sqlite` (SQLite), then restart the server.");
}

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
  globalForPrisma.isSqlite = isSqlite;
}

// A filter for text containing `text`, ignoring case. SQLite has no `mode`
// option, and already ignores the case of ASCII letters.
export function containsText(text: string): { contains: string; mode?: "insensitive" } {
  return isSqlite ? { contains: text } : { contains: text, mode: "insensitive" };
}
