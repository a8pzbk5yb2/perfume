import { useCanGoBack, useNavigate, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";

export type SafeBackPath = "/" | "/wallet" | "/me" | "/team" | "/login";

const HISTORY_STATE_LIMIT = 50;
const memoryStateCache = new Map<string, string>();
const STORAGE_PREFIX = "fg_nav_state:";

function currentHistoryKey(): string {
  if (typeof window === "undefined") return "ssr";
  const st = (window.history.state ?? {}) as { __TSR_key?: string; key?: string; __TSR_index?: number };
  const entry = st.__TSR_key ?? st.key ?? `idx:${st.__TSR_index ?? 0}`;
  return `${window.location.pathname}:${entry}`;
}

function buildStateKey(scopeKey: string): string {
  return `${STORAGE_PREFIX}${currentHistoryKey()}:${scopeKey}`;
}

function readStoredValue<T>(key: string, fallback: T): T {
  const mem = memoryStateCache.get(key);
  let raw: string | null = mem ?? null;
  if (raw === null) {
    try {
      raw = typeof sessionStorage !== "undefined" ? sessionStorage.getItem(key) : null;
    } catch {
      raw = null;
    }
  }
  if (raw === null) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeStoredValue<T>(key: string, value: T): void {
  const raw = JSON.stringify(value);
  if (memoryStateCache.size >= HISTORY_STATE_LIMIT) {
    const oldest = memoryStateCache.keys().next().value;
    if (oldest !== undefined) memoryStateCache.delete(oldest);
  }
  memoryStateCache.set(key, raw);
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.setItem(key, raw);
  } catch {
    // Ignore quota/storage errors in restricted browser contexts; Map keeps in-session state.
  }
}

/**
 * Navigates back to the immediate previous in-app page when router history
 * exists, or replaces to a safe default route when a page is opened directly.
 */
export function useGoBack(fallbackTo: SafeBackPath = "/") {
  const canGoBack = useCanGoBack();
  const router = useRouter();
  const navigate = useNavigate();

  return useCallback(() => {
    if (canGoBack && router.history.canGoBack()) {
      router.history.back();
      return;
    }
    void navigate({ to: fallbackTo, replace: true });
  }, [canGoBack, router, navigate, fallbackTo]);
}

/**
 * Persists UI state (such as active filter tabs) per browser history entry so
 * navigating Back restores the user's previous selection while new forward
 * visits start fresh.
 */
export function usePreservedState<T>(scopeKey: string, initialValue: T): [T, (next: T | ((prev: T) => T)) => void] {
  const key = buildStateKey(scopeKey);
  const keyRef = useRef(key);
  const [value, setValue] = useState<T>(() => readStoredValue(key, initialValue));

  useEffect(() => {
    if (keyRef.current !== key) {
      keyRef.current = key;
      setValue(readStoredValue(key, initialValue));
    }
  }, [key, initialValue]);

  const setPreserved = useCallback(
    (next: T | ((prev: T) => T)) => {
      setValue(prev => {
        const resolved = typeof next === "function" ? (next as (prev: T) => T)(prev) : next;
        writeStoredValue(keyRef.current, resolved);
        return resolved;
      });
    },
    [],
  );

  return [value, setPreserved];
}

