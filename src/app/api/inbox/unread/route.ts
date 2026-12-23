import { getCurrentUser } from "@/lib/auth";
import { countUnread } from "@/lib/inbox";

// Asked for regularly by the sidebar, which can't know what others did.
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return Response.json({ error: "Not signed in" }, { status: 401 });
  return Response.json({ count: await countUnread(user) });
}
