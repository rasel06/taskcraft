import type { Metadata } from "next";
import localFont from "next/font/local";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/components/theme-provider";
import { AccentProvider, ACCENT_INIT_SCRIPT } from "@/components/accent-provider";
import { AppToaster } from "@/components/app-toaster";
import { InlineScript } from "@/components/inline-script";
import "./globals.css";

// The font files are kept in the repo because Google Fonts is not reachable
// from every machine that runs or builds the app.
const geistSans = localFont({
  src: "./fonts/Geist-Variable.woff2",
  variable: "--font-geist-sans",
  weight: "100 900",
});

const geistMono = localFont({
  src: "./fonts/GeistMono-Variable.woff2",
  variable: "--font-geist-mono",
  weight: "100 900",
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: "TaskCraft",
  description: "Project and issue management for modern teams",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <InlineScript html={ACCENT_INIT_SCRIPT} />
        <ThemeProvider>
          <AccentProvider>
            <TooltipProvider delayDuration={300}>{children}</TooltipProvider>
            <AppToaster />
          </AccentProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
