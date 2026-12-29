"use client";

import * as React from "react";
import { ThemeProvider as NextThemesProvider } from "next-themes";
import { inlineScriptType } from "@/components/inline-script";

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="light"
      enableSystem
      storageKey="taskcraft-theme"
      scriptProps={{ type: inlineScriptType() }}
    >
      {children}
    </NextThemesProvider>
  );
}
