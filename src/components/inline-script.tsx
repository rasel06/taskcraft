"use client";

/**
 * Scripts only run when they arrive in the server's HTML. When the browser has
 * to build the page itself, React warns about a script it can't run, so there
 * it is marked as plain text.
 */
export const inlineScriptType = () => (typeof window === "undefined" ? "text/javascript" : "text/plain");

/** A script that runs before the page is first shown. */
export function InlineScript({ html }: { html: string }) {
  return <script type={inlineScriptType()} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: html }} />;
}
