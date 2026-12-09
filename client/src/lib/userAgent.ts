// Short, human-readable device names for session and sign-in lists.
import { translate } from "../i18n/translate";

function browserName(ua: string): string | null {
  if (/Edg(e|A|iOS)?\//.test(ua)) return "Edge";
  if (/OPR\/|Opera/.test(ua)) return "Opera";
  if (/SamsungBrowser\//.test(ua)) return "Samsung Internet";
  if (/Firefox\/|FxiOS\//.test(ua)) return "Firefox";
  if (/CriOS\/|Chrome\/|Chromium\//.test(ua)) return "Chrome";
  if (/Safari\//.test(ua) && /Version\//.test(ua)) return "Safari";
  return null;
}

function systemName(ua: string): string | null {
  if (/iPhone/.test(ua)) return "iPhone";
  if (/iPad/.test(ua)) return "iPad";
  if (/iPod/.test(ua)) return "iPod";
  if (/Android/.test(ua)) return "Android";
  if (/Windows/.test(ua)) return "Windows";
  if (/CrOS/.test(ua)) return "ChromeOS";
  if (/Macintosh|Mac OS X/.test(ua)) return "macOS";
  if (/Linux/.test(ua)) return "Linux";
  return null;
}

/** "Chrome on Windows", "Safari on iPhone", … or "Unknown device" (translated). */
export function describeUserAgent(ua?: string | null): string {
  const value = (ua ?? "").trim();
  if (!value) return translate("common.unknownDevice");
  const browser = browserName(value);
  const os = systemName(value);
  if (browser && os) return translate("common.deviceOn", { browser, os });
  return browser ?? os ?? translate("common.unknownDevice");
}
