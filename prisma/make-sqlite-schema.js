/* eslint-disable @typescript-eslint/no-require-imports */
// Writes prisma/sqlite.schema.prisma, a SQLite version of schema.prisma, for
// running the app locally without PostgreSQL. Run through `npm run db:sqlite`.
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "schema.prisma"), "utf8");
const sqlite = source
  .replace('provider = "postgresql"', 'provider = "sqlite"')
  // SQLite has no native column types.
  .replace(/ +@db\.\w+/g, "");
fs.writeFileSync(
  path.join(__dirname, "sqlite.schema.prisma"),
  `// Generated from schema.prisma by make-sqlite-schema.js. Do not edit.\n${sqlite}`,
);
