import { promises as fs } from "node:fs";
import path from "node:path";

// The turbopackIgnore comments stop the build from treating these runtime paths
// as project files, which would copy the whole repository into the app image.
const UPLOAD_DIR = process.env.UPLOAD_DIR ?? "/app/uploads";

export function uploadPath(...parts: string[]) {
  return path.join(/*turbopackIgnore: true*/ UPLOAD_DIR, ...parts);
}

/**
 * Resolve a path inside UPLOAD_DIR and reject path traversal.
 */
export function safeUploadPath(relativePath: string) {
  const root = path.resolve(/*turbopackIgnore: true*/ UPLOAD_DIR);
  const resolved = path.resolve(/*turbopackIgnore: true*/ root, relativePath);

  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) {
    throw new Error("Invalid upload path");
  }

  return resolved;
}

export async function readUpload(relativePath: string) {
  const absolutePath = safeUploadPath(relativePath);
  return fs.readFile(/*turbopackIgnore: true*/ absolutePath);
}

export async function deleteUpload(relativePath: string) {
  const absolutePath = safeUploadPath(relativePath);

  try {
    await fs.unlink(/*turbopackIgnore: true*/ absolutePath);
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
    await fs.access(/*turbopackIgnore: true*/ safeUploadPath(relativePath));
    return true;
  } catch {
    return false;
  }
}
