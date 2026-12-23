import { NextResponse } from "next/server";
import { ALLOWED_ATTACHMENT_TYPES } from "@/lib/attachments";

// Serves an uploaded file safely on the app's own origin. The type recorded at
// upload time was claimed by the uploader's browser, so it is ignored: the type
// comes from the stored file's extension, which the upload checked.
export function attachmentResponse(file: Buffer<ArrayBuffer>, attachment: { url: string; fileName: string }) {
  const ext = attachment.url.slice(attachment.url.lastIndexOf(".")).toLowerCase();
  const type = Object.entries(ALLOWED_ATTACHMENT_TYPES).find(([, exts]) => exts.includes(ext))?.[0];

  const headers = new Headers({
    "Content-Type": type?.startsWith("text/") ? `${type}; charset=utf-8` : (type ?? "application/octet-stream"),
    "Content-Length": String(file.length),
    "Content-Disposition": `${type ? "inline" : "attachment"}; filename="${encodeURIComponent(attachment.fileName)}"`,
    "Cache-Control": "private, no-store",
    // Never let the browser guess a more dangerous type, such as HTML.
    "X-Content-Type-Options": "nosniff",
  });

  // Blocks scripts when a file, notably an SVG, is opened directly. PDFs are
  // left out because browsers' built-in PDF viewers don't work when sandboxed.
  if (type !== "application/pdf") {
    headers.set(
      "Content-Security-Policy",
      "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; sandbox",
    );
  }

  return new NextResponse(file, { status: 200, headers });
}
