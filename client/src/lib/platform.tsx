/* eslint-disable react-refresh/only-export-components -- PlatformProvider and usePlatform live together by design (SPEC §6.1). */
// Public platform settings (GET /settings/public), cached for offline use.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import api from "../services/api";
import type { AnnouncementTone, PublicPlatformSettings, ReservationSettings } from "../types/api";

export const PLATFORM_CACHE_KEY = "renta_platform_cache";

/** Used before the first answer and when offline without a cache (mirrors the server defaults). */
export const DEFAULT_PUBLIC_SETTINGS: PublicPlatformSettings = {
  branding: {
    platformName: "RENTA",
    tagline: "Long-term rentals in Calapan City.",
    supportEmail: "",
    supportPhone: "",
  },
  announcement: { enabled: false },
  uploads: { listingPhotoMaxMB: 5, documentMaxMB: 5, panoramaMaxMB: 15, tourCaptureMaxMB: 8, avatarMaxMB: 2 },
  documentVerification: {
    requireGovernmentId: true,
    requireProofOfAuthority: true,
    acceptPdf: true,
    allowResubmissionAfterRejection: true,
  },
  listingVerification: { requirePhoto: true, minDescriptionLength: 1, maxPanoramas: 5 },
  reservations: {},
  notifications: { inAppAvailable: true, emailAvailable: false, pushAvailable: false },
  security: { minPasswordLength: 8 },
};

type Dict = Record<string, unknown>;

function record(value: unknown): Dict {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Dict) : {};
}

function text(value: unknown, fallback: string): string {
  return typeof value === "string" ? value : fallback;
}

function flag(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function count(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback;
}

function primitives(value: unknown): ReservationSettings {
  const out: ReservationSettings = {};
  for (const [key, item] of Object.entries(record(value))) {
    if (typeof item === "number" || typeof item === "boolean" || typeof item === "string") out[key] = item;
  }
  return out;
}

/** Fills gaps and drops wrong types so the UI can trust every field. */
export function normalizePublicSettings(input: unknown): PublicPlatformSettings {
  const d = DEFAULT_PUBLIC_SETTINGS;
  const src = record(input);
  const branding = record(src.branding);
  const announcement = record(src.announcement);
  const uploads = record(src.uploads);
  const documents = record(src.documentVerification);
  const listing = record(src.listingVerification);
  const notifications = record(src.notifications);
  const security = record(src.security);
  const announcementMessage = text(announcement.message, "").trim();
  const tone: AnnouncementTone = announcement.tone === "warning" ? "warning" : "info";

  return {
    branding: {
      platformName: text(branding.platformName, "").trim() || d.branding.platformName,
      tagline: text(branding.tagline, d.branding.tagline),
      supportEmail: text(branding.supportEmail, ""),
      supportPhone: text(branding.supportPhone, ""),
    },
    announcement: announcement.enabled === true && announcementMessage
      ? { enabled: true, message: announcementMessage, tone }
      : { enabled: false },
    uploads: {
      listingPhotoMaxMB: count(uploads.listingPhotoMaxMB, d.uploads.listingPhotoMaxMB),
      documentMaxMB: count(uploads.documentMaxMB, d.uploads.documentMaxMB),
      panoramaMaxMB: count(uploads.panoramaMaxMB, d.uploads.panoramaMaxMB),
      tourCaptureMaxMB: count(uploads.tourCaptureMaxMB, d.uploads.tourCaptureMaxMB),
      avatarMaxMB: count(uploads.avatarMaxMB, d.uploads.avatarMaxMB),
    },
    documentVerification: {
      requireGovernmentId: flag(documents.requireGovernmentId, d.documentVerification.requireGovernmentId),
      requireProofOfAuthority: flag(documents.requireProofOfAuthority, d.documentVerification.requireProofOfAuthority),
      acceptPdf: flag(documents.acceptPdf, d.documentVerification.acceptPdf),
      allowResubmissionAfterRejection: flag(
        documents.allowResubmissionAfterRejection,
        d.documentVerification.allowResubmissionAfterRejection,
      ),
    },
    listingVerification: {
      requirePhoto: flag(listing.requirePhoto, d.listingVerification.requirePhoto),
      minDescriptionLength: count(listing.minDescriptionLength, d.listingVerification.minDescriptionLength),
      maxPanoramas: count(listing.maxPanoramas, d.listingVerification.maxPanoramas),
    },
    reservations: primitives(src.reservations),
    notifications: {
      inAppAvailable: flag(notifications.inAppAvailable, d.notifications.inAppAvailable),
      emailAvailable: flag(notifications.emailAvailable, d.notifications.emailAvailable),
      pushAvailable: flag(notifications.pushAvailable, d.notifications.pushAvailable),
    },
    security: {
      minPasswordLength: count(security.minPasswordLength, d.security.minPasswordLength) || d.security.minPasswordLength,
    },
  };
}

function readCache(): PublicPlatformSettings {
  try {
    const raw = localStorage.getItem(PLATFORM_CACHE_KEY);
    return raw ? normalizePublicSettings(JSON.parse(raw)) : DEFAULT_PUBLIC_SETTINGS;
  } catch {
    return DEFAULT_PUBLIC_SETTINGS;
  }
}

function writeCache(settings: PublicPlatformSettings): void {
  try {
    localStorage.setItem(PLATFORM_CACHE_KEY, JSON.stringify(settings));
  } catch {
    // The cache is optional.
  }
}

export interface PlatformContextValue {
  settings: PublicPlatformSettings;
  /** True until the first request finishes (successfully or not). */
  loading: boolean;
  /** Fetches the settings again (e.g. after a super admin saves them). */
  reload: () => Promise<void>;
}

const PlatformContext = createContext<PlatformContextValue>({
  settings: DEFAULT_PUBLIC_SETTINGS,
  loading: false,
  reload: async () => {},
});

async function fetchPublicSettings(): Promise<PublicPlatformSettings> {
  const response = await api.get<unknown>("/settings/public");
  return normalizePublicSettings(response.data);
}

export function PlatformProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<PublicPlatformSettings>(readCache);
  const [loading, setLoading] = useState(true);

  const apply = useCallback((next: PublicPlatformSettings) => {
    setSettings(next);
    writeCache(next);
  }, []);

  const reload = useCallback(async () => {
    try {
      apply(await fetchPublicSettings());
    } catch {
      // Offline or unreachable: keep the cached (or default) settings.
    } finally {
      setLoading(false);
    }
  }, [apply]);

  // Load on start and again whenever the device comes back online.
  useEffect(() => {
    let active = true;
    const load = () => {
      fetchPublicSettings()
        .then((next) => {
          if (active) apply(next);
        })
        .catch(() => {
          // Offline or unreachable: keep the cached (or default) settings.
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    };
    load();
    window.addEventListener("online", load);
    return () => {
      active = false;
      window.removeEventListener("online", load);
    };
  }, [apply]);

  const platformName = settings.branding.platformName;
  useEffect(() => {
    document.title = platformName;
  }, [platformName]);

  const value = useMemo<PlatformContextValue>(() => ({ settings, loading, reload }), [settings, loading, reload]);

  return <PlatformContext.Provider value={value}>{children}</PlatformContext.Provider>;
}

export function usePlatform(): PlatformContextValue {
  return useContext(PlatformContext);
}
