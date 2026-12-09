// Shared types, parsers and helpers for the tenant dashboard views.
import type { IconName } from "../../components/shell/icons";
import type { TranslateVars } from "../../i18n/translate";

export type Translate = (key: string, vars?: TranslateVars) => string;

/** Dashboard views (`/tenant?view=<id>`). */
export const TENANT_VIEWS = [
  "home",
  "discover",
  "saved",
  "reservations",
  "history",
  "notifications",
  "profile",
  "settings",
  "help",
] as const;
export type TenantView = (typeof TENANT_VIEWS)[number];

/** Listing types exactly as stored in the database (values stay English; labels are translated). */
export const LISTING_TYPES = ["Private room", "Studio unit", "1BR unit", "2BR unit", "Bedspace"] as const;
export type ListingType = (typeof LISTING_TYPES)[number];

const TYPE_LABEL_KEYS: Record<ListingType, string> = {
  "Private room": "tenant.type.privateRoom",
  "Studio unit": "tenant.type.studio",
  "1BR unit": "tenant.type.oneBedroom",
  "2BR unit": "tenant.type.twoBedroom",
  Bedspace: "tenant.type.bedspace",
};

export const TYPE_ICONS: Record<ListingType, IconName> = {
  "Private room": "door",
  "Studio unit": "layers",
  "1BR unit": "building",
  "2BR unit": "building",
  Bedspace: "bed",
};

export function isListingType(value: unknown): value is ListingType {
  return typeof value === "string" && (LISTING_TYPES as readonly string[]).includes(value);
}

/** Translated label for a listing type; unknown values are shown as stored. */
export function typeLabel(t: Translate, type: string): string {
  return isListingType(type) ? t(TYPE_LABEL_KEYS[type]) : type;
}

export interface PriceRange {
  id: string;
  min?: number;
  max?: number;
}

export const PRICE_RANGES: readonly PriceRange[] = [
  { id: "any" },
  { id: "under5k", max: 5000 },
  { id: "5kto8k", min: 5000, max: 8000 },
  { id: "over8k", min: 8000 },
];

export const CAPACITY_OPTIONS: readonly { id: string; min?: number }[] = [
  { id: "any" },
  { id: "1", min: 1 },
  { id: "2", min: 2 },
  { id: "3", min: 3 },
];

export const COMPARE_LIMIT = 2;

export interface TenantListing {
  _id: string;
  title: string;
  type: string;
  barangay: string;
  price: number;
  transparency: number;
  verified: boolean;
  capacity: number;
  lat?: number;
  lng?: number;
  imageUrl?: string;
  hasTour: boolean;
  createdAt?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function str(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function toListing(value: unknown): TenantListing | null {
  if (!isRecord(value)) return null;
  const id = str(value._id);
  const title = str(value.title);
  if (!id || !title) return null;
  const panoramas = Array.isArray(value.panoramas) ? value.panoramas : [];
  return {
    _id: id,
    title,
    type: str(value.type) ?? "",
    barangay: str(value.barangay) ?? "",
    price: num(value.price) ?? 0,
    transparency: num(value.transparency) ?? 0,
    verified: value.verified === true,
    capacity: num(value.capacity) ?? 1,
    lat: num(value.lat),
    lng: num(value.lng),
    imageUrl: str(value.imageUrl),
    hasTour: panoramas.length > 0 || Boolean(str(value.panoramaUrl)),
    createdAt: str(value.createdAt),
  };
}

export function toListings(value: unknown): TenantListing[] {
  if (!Array.isArray(value)) return [];
  return value.map(toListing).filter((item): item is TenantListing => item !== null);
}

export interface HistoryEntry {
  listing: TenantListing;
  viewedAt: string;
}

/** Viewing history, skipping entries whose listing no longer exists. */
export function toHistory(value: unknown): HistoryEntry[] {
  if (!Array.isArray(value)) return [];
  const entries: HistoryEntry[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const listing = toListing(item.listing);
    if (listing) entries.push({ listing, viewedAt: str(item.viewedAt) ?? "" });
  }
  return entries;
}

export type ReservationStatus =
  | "queued"
  | "payment_pending"
  | "confirmed"
  | "rejected"
  | "expired"
  | "cancelled"
  | "conflict";

const RESERVATION_STATUSES: readonly ReservationStatus[] = [
  "queued",
  "payment_pending",
  "confirmed",
  "rejected",
  "expired",
  "cancelled",
  "conflict",
];

export interface TenantReservation {
  _id: string;
  status: ReservationStatus;
  downPaymentAmount?: number;
  occupants?: number;
  intendedMoveIn?: string;
  paymentDeadlineAt?: string;
  ownerResponse?: string;
  cancellationReason?: string;
  queuePosition?: number;
  createdAt?: string;
  updatedAt?: string;
  ownerDecisionAt?: string;
  unit: { id?: string; title?: string; barangay?: string; price?: number; type?: string };
}

export function toReservations(value: unknown): TenantReservation[] {
  if (!Array.isArray(value)) return [];
  const reservations: TenantReservation[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    const id = str(item._id);
    const rawStatus = str(item.queueStatus);
    if (!id || !rawStatus) continue;
    const status = (RESERVATION_STATUSES as readonly string[]).includes(rawStatus)
      ? (rawStatus as ReservationStatus)
      : "conflict";
    const unit = isRecord(item.unitId) ? item.unitId : {};
    reservations.push({
      _id: id,
      status,
      downPaymentAmount: num(item.downPaymentAmount),
      occupants: num(item.occupants),
      intendedMoveIn: str(item.intendedMoveIn),
      paymentDeadlineAt: str(item.paymentDeadlineAt),
      ownerResponse: str(item.ownerResponse),
      cancellationReason: str(item.cancellationReason),
      queuePosition: num(item.queuePosition),
      createdAt: str(item.createdAt),
      updatedAt: str(item.updatedAt),
      ownerDecisionAt: str(item.ownerDecisionAt),
      unit: {
        id: str(unit._id),
        title: str(unit.title),
        barangay: str(unit.barangay),
        price: num(unit.price),
        type: str(unit.type),
      },
    });
  }
  return reservations;
}

export const RESERVATION_TONES: Record<ReservationStatus, "success" | "warning" | "danger" | "neutral" | "info"> = {
  queued: "info",
  payment_pending: "warning",
  confirmed: "success",
  rejected: "danger",
  expired: "neutral",
  cancelled: "neutral",
  conflict: "neutral",
};

export function statusLabel(t: Translate, status: ReservationStatus): string {
  return t(`tenant.status.${status}`);
}

export function isCancellable(reservation: TenantReservation): boolean {
  return reservation.status === "queued" || reservation.status === "payment_pending";
}

/** The reservation that needs the tenant's attention first (payment → waiting → confirmed). */
export function pickActiveReservation(reservations: readonly TenantReservation[]): TenantReservation | undefined {
  for (const status of ["payment_pending", "queued", "confirmed"] as const) {
    const match = reservations.find((reservation) => reservation.status === status);
    if (match) return match;
  }
  return undefined;
}

/** Great-circle distance in kilometres. */
export function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const KM_PER_MILE = 1.609344;
