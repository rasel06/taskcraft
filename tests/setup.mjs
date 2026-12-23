// Resolves the "@/..." alias and points Prisma at the test database, so tests
// can never write to the development or production data.
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith("_test")) {
  throw new Error('Set TEST_DATABASE_URL in .env to a database whose name ends in "_test"');
}
process.env.DATABASE_URL = url;

// Uploads made by tests go to a folder of their own.
const uploads = mkdtempSync(join(tmpdir(), "taskcraft-test-"));
process.env.UPLOAD_DIR = uploads;
process.on("exit", () => rmSync(uploads, { recursive: true, force: true }));

// Never notify real people from a test run.
delete process.env.TELEGRAM_BOT_TOKEN;
delete process.env.SLACK_WEBHOOK_URL;
globalThis.fetch = async () => {
  throw new Error("Network access is blocked in tests");
};

const STUBS = { "next/headers": "headers", "next/cache": "cache", "next/navigation": "navigation" };

const src = new URL("../src/", import.meta.url);

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (STUBS[specifier]) return nextResolve(new URL(`./stubs/${STUBS[specifier]}.mjs`, import.meta.url).href, context);
    if (specifier === "./unwrap") return nextResolve("./unwrap.ts", context);
    if (specifier === "next/server") return nextResolve("next/server.js", context);
    if (!specifier.startsWith("@/")) return nextResolve(specifier, context);
    const file = [".ts", "/index.ts"].map((end) => new URL(specifier.slice(2) + end, src)).find((url) => existsSync(url));
    return nextResolve(file?.href ?? specifier, context);
  },
});
