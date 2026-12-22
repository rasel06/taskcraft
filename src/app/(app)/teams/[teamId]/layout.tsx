import Link from "next/link";
import { ArrowLeft } from "lucide-react";

// Shared chrome for a team's action pages (Issues, Cycles, Roadmaps,
// Settings): a slim bar to get back to the Teams list.
export default function TeamSectionLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center border-b border-border px-5 py-2">
        <Link
          href="/teams"
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Teams
        </Link>
      </div>
      {children}
    </div>
  );
}
