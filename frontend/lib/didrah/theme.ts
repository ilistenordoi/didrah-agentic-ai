"use client";

import { useSyncExternalStore } from "react";

/**
 * Light / dark theme. The choice lives on <html data-theme>, so every token in tokens.css follows it.
 * Default: the operating-system preference. A manual choice is remembered in localStorage.
 * Integration: if the backend stores user preferences, persist `theme` there instead.
 */
export type Theme = "light" | "dark";
const KEY = "didrah-theme";
const listeners = new Set<() => void>();

function initial(): Theme {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === "light" || saved === "dark") return saved;
  } catch { /* storage blocked: fall through */ }
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

let current: Theme = typeof window === "undefined" ? "light" : initial();
if (typeof document !== "undefined") document.documentElement.dataset.theme = current;

export function setTheme(t: Theme) {
  current = t;
  document.documentElement.dataset.theme = t;
  try { localStorage.setItem(KEY, t); } catch { /* ignore */ }
  listeners.forEach((l) => l());
}

export function useTheme(): [Theme, (t: Theme) => void] {
  const t = useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => current, () => "light" as Theme);
  return [t, setTheme];
}
