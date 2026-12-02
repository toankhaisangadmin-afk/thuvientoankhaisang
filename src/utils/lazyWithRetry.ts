import React, { lazy } from "react";

const CHUNK_RELOAD_KEY = "tks_chunk_reload_at";
const CHUNK_RELOAD_COOLDOWN_MS = 15_000;

export function isChunkLoadError(err: unknown): boolean {
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === "string"
        ? err
        : String(err || "");
  const lower = msg.toLowerCase();
  return (
    lower.includes("failed to fetch dynamically imported module") ||
    lower.includes("importing a module script failed") ||
    lower.includes("error loading dynamically imported module") ||
    lower.includes("loading chunk") ||
    lower.includes("loading css chunk") ||
    lower.includes("unable to preload css")
  );
}

export async function clearServiceWorkerAndCaches(): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister().catch(() => false)));
    }
  } catch {
    // ignore SW unregister errors
  }
  try {
    if ("caches" in window) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((k) => window.caches.delete(k).catch(() => false)));
    }
  } catch {
    // ignore CacheStorage clear errors
  }
}

export async function recoverFromStaleChunk(forceReload = false): Promise<boolean> {
  if (typeof window === "undefined") return false;
  try {
    const lastAt = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY) || "0");
    if (!forceReload && Date.now() - lastAt < CHUNK_RELOAD_COOLDOWN_MS) {
      return false;
    }
    window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
  } catch {
    // ignore sessionStorage errors
  }

  await clearServiceWorkerAndCaches();
  window.location.reload();
  return true;
}

export function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    try {
      return await factory();
    } catch (err) {
      if (isChunkLoadError(err)) {
        const reloaded = await recoverFromStaleChunk(false);
        if (reloaded) {
          // Keep Suspense waiting while the browser reloads fresh assets
          return await new Promise<{ default: T }>(() => {});
        }
      }
      throw err;
    }
  });
}
