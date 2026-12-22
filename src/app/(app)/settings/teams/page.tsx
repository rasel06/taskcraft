import { redirect } from "next/navigation";

// Teams now live at the top-level /teams page (listed like /projects).
export default function TeamsSettingsRedirect() {
  redirect("/teams");
}
