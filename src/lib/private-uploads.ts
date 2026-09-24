import { promises as fs } from "node:fs";
import path from "node:path";

const UPLOAD_DIR = process.env.UPLOAD_DIR ?? "/app/uploads";

export function uploadPath(...parts: string[]) {
  return path.join(UPLOAD_DIR, ...parts);
}

/**
 * Resolve a path inside UPLOAD_DIR and reject path traversal.
 */
export function safeUploadPath(relativePath: string) {
  const root = path.resolve(UPLOAD_DIR);
  const resolved = path.resolve(root, relativePath);

  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) {
    throw new Error("Invalid upload path");
  }

  return resolved;
}

export async function readUpload(relativePath: string) {
  const absolutePath = safeUploadPath(relativePath);
  return fs.readFile(absolutePath);
}

export async function deleteUpload(relativePath: string) {
  const absolutePath = safeUploadPath(relativePath);

  try {
    await fs.unlink(absolutePath);
  } catch (error) {
    const code =
      error instanceof Error && "code" in error
        ? (error as NodeJS.ErrnoException).code
        : undefined;

    if (code !== "ENOENT") {
      throw error;
    }
  }
}

export async function uploadExists(relativePath: string) {
  try {
    await fs.access(safeUploadPath(relativePath));
    return true;
  } catch {
    return false;
  }
}
