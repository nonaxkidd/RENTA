import { useEffect, useState } from "react";

export type InstallOutcome = "accepted" | "dismissed" | "unavailable";
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}
export interface InstallPromptState {
  canInstall: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  promptInstall: () => Promise<InstallOutcome>;
}

function detectInstalled(): boolean {
  if (typeof window === "undefined") return false;
  const standalone = window.matchMedia?.("(display-mode: standalone)").matches;
  return Boolean(standalone || (navigator as Navigator & { standalone?: boolean }).standalone === true);
}
function detectIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

// Capture the browser event at module load, not only when the Settings page mounts.
// The install prompt is often fired long before a user opens Settings.
let deferredPrompt: BeforeInstallPromptEvent | null = null;
let installed = detectInstalled();
const subscribers = new Set<() => void>();
function notifySubscribers() { subscribers.forEach((listener) => listener()); }
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (raw) => {
    raw.preventDefault();
    deferredPrompt = raw as BeforeInstallPromptEvent;
    notifySubscribers();
  });
  window.addEventListener("appinstalled", () => {
    installed = true;
    deferredPrompt = null;
    notifySubscribers();
  });
  window.matchMedia?.("(display-mode: standalone)").addEventListener?.("change", () => {
    installed = detectInstalled();
    notifySubscribers();
  });
}

export function useInstallPrompt(): InstallPromptState {
  const [, refresh] = useState(0);
  useEffect(() => {
    const listener = () => refresh((value) => value + 1);
    subscribers.add(listener);
    return () => { subscribers.delete(listener); };
  }, []);
  async function promptInstall(): Promise<InstallOutcome> {
    if (!deferredPrompt || installed) return "unavailable";
    const prompt = deferredPrompt;
    deferredPrompt = null;
    notifySubscribers();
    try {
      await prompt.prompt();
      const choice = await prompt.userChoice;
      if (choice.outcome === "accepted") installed = true;
      notifySubscribers();
      return choice.outcome;
    } catch {
      notifySubscribers();
      return "unavailable";
    }
  }
  return { canInstall: Boolean(deferredPrompt) && !installed, isInstalled: installed, isIOS: detectIOS(), promptInstall };
}

export default useInstallPrompt;
