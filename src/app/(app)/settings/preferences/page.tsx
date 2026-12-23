import { ThemeToggle } from "@/components/theme-toggle";
import { AccentPicker } from "@/components/accent-picker";

export default function PreferencesPage() {
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-sm font-semibold text-foreground">Preferences</h1>
      <div className="max-w-md space-y-1.5">
        <p className="text-sm text-foreground">Theme</p>
        <ThemeToggle />
      </div>
      <div className="max-w-md space-y-1.5">
        <p className="text-sm text-foreground">Accent color</p>
        <AccentPicker />
      </div>
    </div>
  );
}
