// Resolves the "@/..." alias and points Prisma at the test database, so tests
// can never write to the development or production data.
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";

const url = process.env.TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith("_test")) {
  throw new Error('Set TEST_DATABASE_URL in .env to a database whose name ends in "_test"');
}
process.env.DATABASE_URL = url;

const src = new URL("../src/", import.meta.url);

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (!specifier.startsWith("@/")) return nextResolve(specifier, context);
    const file = new URL(`${specifier.slice(2)}.ts`, src);
    return nextResolve(existsSync(file) ? file.href : specifier, context);
  },
});
