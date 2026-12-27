"use client";

import * as React from "react";

// Values are read from localStorage once, then kept here so that they still
// work for the visit when the browser blocks storage.
const cache = new Map<string, string | null>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function read(key: string) {
  if (!cache.has(key)) {
    let value: string | null = null;
    try {
      value = window.localStorage.getItem(key);
    } catch {
      // storage is blocked
    }
    cache.set(key, value);
  }
  return cache.get(key) ?? null;
}

function write(key: string, value: string) {
  cache.set(key, value);
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // storage is blocked
  }
  listeners.forEach((listener) => listener());
}

/** A localStorage string. It is null on the server and during hydration. */
export function useStoredValue(key: string) {
  const value = React.useSyncExternalStore(subscribe, () => read(key), () => null);
  const setValue = React.useCallback((next: string) => write(key, next), [key]);
  return [value, setValue] as const;
}
