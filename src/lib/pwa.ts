import { useEffect, useState } from "react";

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installedFlag = false;
let initialized = false;
const listeners = new Set<() => void>();

function notify() {
  for (const fn of listeners) fn();
}

export function isStandalonePwa(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)")?.matches === true
    || (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function isIosDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iphone|ipad|ipod/i.test(navigator.userAgent) && !(window as Window & { MSStream?: unknown }).MSStream;
}

export function initPwaListeners(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  installedFlag = isStandalonePwa();

  window.addEventListener("beforeinstallprompt", e => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    notify();
  });

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    installedFlag = true;
    notify();
  });

  if ("serviceWorker" in navigator) {
    const register = () => {
      void navigator.serviceWorker.register("/sw.js").catch(() => {});
    };
    if (document.readyState === "complete") register();
    else window.addEventListener("load", register);
  }
}

export function getPwaState() {
  return {
    canPrompt: deferredPrompt !== null,
    isInstalled: installedFlag || isStandalonePwa(),
    isIos: isIosDevice(),
  };
}

export type PwaTriggerOutcome = "accepted" | "dismissed" | "already-installed" | "manual-guide";

export async function triggerPwaInstall(): Promise<PwaTriggerOutcome> {
  if (installedFlag || isStandalonePwa()) return "already-installed";
  if (!deferredPrompt) return "manual-guide";

  const promptEv = deferredPrompt;
  deferredPrompt = null;
  notify();

  await promptEv.prompt();
  const choice = await promptEv.userChoice;
  if (choice.outcome === "accepted") {
    installedFlag = true;
    notify();
    return "accepted";
  }
  return "dismissed";
}

/** Resets singleton PWA listener state for isolated unit tests. */
export function resetPwaStateForTest(): void {
  deferredPrompt = null;
  installedFlag = false;
  initialized = false;
  notify();
}

export function usePwaInstall() {
  const [, setTick] = useState(0);

  useEffect(() => {
    initPwaListeners();
    const onUpdate = () => setTick(t => t + 1);
    listeners.add(onUpdate);
    return () => {
      listeners.delete(onUpdate);
    };
  }, []);

  return {
    ...getPwaState(),
    install: triggerPwaInstall,
  };
}

