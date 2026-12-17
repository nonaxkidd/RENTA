import { useState, useMemo, useEffect, useRef } from "react";
import type { FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import SettingsPage, { type SettingsSectionId } from "./settings/SettingsPage";
import { MapContainer, TileLayer, Marker, Tooltip } from "react-leaflet";
import { LockToCalapan } from "../components/BarangayPinMap";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import api from "../services/api";
import { apiErrorMessage } from "../lib/apiError";
import { CompareBar } from "../components/CompareWidgets";
import { NotificationList } from "../components/NotificationList";
import { useNotificationFeed } from "../components/useNotificationFeed";
import type { CompareItem } from "../components/CompareWidgets";
import "../components/CompareWidgets.css";
import "./tenantDashboard.css";
import "./tenant/tenantCalapan.css";
import "./dashboardPolish.css";
import { StatusBadge } from "../components/ui/Badge";
import ListingImage from "../components/ListingImage";
import { TenantCardGrid, TenantCardSkeletons, TenantEmptyState, TenantListingCard, TenantSummaryStrip, type SummaryItem } from "./tenant/TenantViewParts";
import { peso } from "../utils/money";

interface RentaUser {
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  role?: string;
}

interface ApiListing {
  _id: string;
  title: string;
  type: string;
  barangay: string;
  price: number;
  transparency: number;
  verified: boolean;
  capacity: number;
  lat: number;
  lng: number;
  imageUrl?: string;
  panoramaUrl?: string;
  panoramas?: { label: string; url: string }[];
}

interface HistoryEntry {
  listing: ApiListing | null;
  viewedAt: string;
}

const CALAPAN_CENTER: [number, number] = [13.4117, 121.1803];

const TYPE_OPTIONS = ["All types", "Private room", "Studio unit", "1BR unit", "2BR unit", "Bedspace"];
const PRICE_OPTIONS = [
  { label: "Any price", min: 0, max: Infinity },
  { label: "Under ₱5,000", min: 0, max: 5000 },
  { label: "₱5,000 - ₱8,000", min: 5000, max: 8000 },
  { label: "Over ₱8,000", min: 8000, max: Infinity },
];
const CAPACITY_OPTIONS = ["Any capacity", "1 person", "2 people", "3+ people"];

const COMPARE_KEY = "renta_compare";
const COMPARE_LIMIT = 2;

type ActiveView = "discover" | "saved" | "history" | "reservations" | "notifications" | "account" | "settings";

/* ---------- LINE ICONS (hand-built, no external library) ---------- */

function IconMenu() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <line x1="3" y1="6" x2="21" y2="6" />
      <line x1="3" y1="12" x2="21" y2="12" />
      <line x1="3" y1="18" x2="21" y2="18" />
    </svg>
  );
}
function IconHome() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 11.5 12 4l9 7.5" />
      <path d="M5 10v10h5v-6h4v6h5V10" />
    </svg>
  );
}
function IconHeart() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 21s-7-4.5-9.5-9A5.5 5.5 0 0 1 12 6a5.5 5.5 0 0 1 9.5 6c-2.5 4.5-9.5 9-9.5 9z" />
    </svg>
  );
}
function IconClock() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 3" />
    </svg>
  );
}
function IconBell() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 8a6 6 0 0 1 12 0c0 4 1.5 5.5 1.5 5.5H4.5S6 12 6 8z" />
      <path d="M10 19a2 2 0 0 0 4 0" />
    </svg>
  );
}
function IconSettings() {
  return (
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-1.7 1.7-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5v.2h-2.4v-.2a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1L8 17l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H6v-2.4h.9a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9L8 8.6l1.7-1.7.1.1a1.7 1.7 0 0 0 1.9.3 1.7 1.7 0 0 0 1-1.5v-.2h2.4v.2a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1 1.7 1.7-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.5 1h.2v2.4h-.2a1.7 1.7 0 0 0-1.5 1z" />
    </svg>
  );
}

function IconPower() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2v8" />
      <path d="M6.5 6.5a8 8 0 1 0 11 0" />
    </svg>
  );
}
function IconBed() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 18v-6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v6" />
      <path d="M3 18v2" />
      <path d="M21 18v2" />
      <path d="M7 10V8a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v2" />
    </svg>
  );
}
function IconDoor() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="5" y="3" width="14" height="18" rx="1" />
      <circle cx="14" cy="12" r="0.8" fill="currentColor" stroke="none" />
    </svg>
  );
}
function IconLayers() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polygon points="12 2 2 7 12 12 22 7 12 2" />
      <polyline points="2 17 12 22 22 17" />
      <polyline points="2 12 12 17 22 12" />
    </svg>
  );
}
function IconBuilding() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="3" width="16" height="18" rx="1" />
      <path d="M9 21v-4h6v4" />
    </svg>
  );
}

const TYPE_ICONS: Record<string, () => React.ReactElement> = {
  "Private room": IconDoor,
  "Studio unit": IconLayers,
  "1BR unit": IconBuilding,
  "2BR unit": IconBuilding,
  "Bedspace": IconBed,
};

function createPinIcon(verified: boolean) {
  const fill = verified ? "#d7f542" : "#061f29";
  const dot = verified ? "#061f29" : "#f5f4ed";
  const svg = `
    <svg width="28" height="38" viewBox="0 0 28 38" xmlns="http://www.w3.org/2000/svg">
      <path d="M14 0C6.3 0 0 6.3 0 14c0 10.5 14 24 14 24s14-13.5 14-24C28 6.3 21.7 0 14 0z" fill="${fill}" stroke="#ffffff" stroke-width="1.5"/>
      <circle cx="14" cy="14" r="5" fill="${dot}"/>
    </svg>`;
  return L.divIcon({
    className: "gps-marker-wrapper",
    html: svg,
    iconSize: [28, 38],
    iconAnchor: [14, 38],
    popupAnchor: [0, -34],
  });
}

function getAuthHeaders() {
  const token = localStorage.getItem("renta_token");
  return { headers: { Authorization: `Bearer ${token}` } };
}

function printReservationReceipt(reservation: any, listing: any, amount: number, user: any) {
  const escapeHtml = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char] as string);
  const popup = window.open("", "_blank", "width=760,height=900");
  if (!popup) {
    window.alert("Allow pop-ups for RENTA to print your receipt.");
    return;
  }
  const tenantName = [user?.firstName, user?.lastName].filter(Boolean).join(" ") || "Tenant";
  const moveIn = reservation.intendedMoveIn ? new Date(reservation.intendedMoveIn).toLocaleDateString() : "—";
  const moveOut = reservation.requestedMoveOut ? new Date(reservation.requestedMoveOut).toLocaleDateString() : "—";
  popup.document.open();
  popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>RENTA Receipt</title>
<style>*{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#17211d;margin:0;padding:40px;background:#fff}.receipt{max-width:680px;margin:0 auto;border:1px solid #d8dfda;padding:36px}.brand{font-weight:800;font-size:24px;letter-spacing:.08em;color:#205b48}.kicker{font-size:11px;letter-spacing:.16em;font-weight:700;color:#557267;margin:28px 0 8px}h1{font-size:28px;margin:0 0 24px}.row{display:flex;justify-content:space-between;gap:20px;padding:13px 0;border-bottom:1px solid #e5e9e6}.label{color:#68756f}.value{text-align:right;font-weight:600}.total{font-size:20px;font-weight:800;margin-top:24px}.status{display:inline-block;padding:6px 10px;border:1px solid #a9c8b7;color:#205b48;font-weight:700}footer{margin-top:36px;padding-top:18px;border-top:1px solid #e5e9e6;color:#68756f;font-size:12px}@media print{body{padding:0}.receipt{border:0;max-width:none;padding:24px}}</style>
</head><body><main class="receipt"><div class="brand">RENTA</div><p class="kicker">PAYMENT RECEIPT</p><h1>Reservation receipt</h1>
<div class="row"><span class="label">Receipt reference</span><span class="value">${escapeHtml(reservation._id)}</span></div>
<div class="row"><span class="label">Tenant</span><span class="value">${escapeHtml(tenantName)}</span></div>
<div class="row"><span class="label">Property</span><span class="value">${escapeHtml(listing?.title || "Listing")}</span></div>
<div class="row"><span class="label">Location</span><span class="value">${escapeHtml(listing?.barangay || "Calapan City")}</span></div>
<div class="row"><span class="label">Move-in date</span><span class="value">${escapeHtml(moveIn)}</span></div>
<div class="row"><span class="label">Move-out date</span><span class="value">${escapeHtml(moveOut)}</span></div>
<div class="row"><span class="label">Payment status</span><span class="value"><span class="status">CONFIRMED</span></span></div>
<div class="total">Down payment: ₱${escapeHtml(amount.toLocaleString("en-PH"))}</div>
<footer>Generated by RENTA · Keep this receipt for your records.</footer></main><script>window.onload=()=>window.print();</script></body></html>`);
  popup.document.close();
}

function formatRelativeTime(dateString: string) {
  const diffMs = Date.now() - new Date(dateString).getTime();
  const diffMins = Math.floor(diffMs / (1000 * 60));
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffMins < 1) return "Just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays === 1) return "Yesterday";
  return `${diffDays} days ago`;
}

// Selected comparison listings live in sessionStorage, so they survive
// going to the compare page and coming back (but not closing the tab).
function loadCompare(): CompareItem[] {
  try {
    const raw = sessionStorage.getItem(COMPARE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];

    if (!Array.isArray(parsed)) return [];

    return parsed
      .filter((item) => item && typeof item.id === "string" && typeof item.title === "string")
      .slice(0, COMPARE_LIMIT);
  } catch {
    return [];
  }
}

function TenantDashboard() {
  const navigate = useNavigate();

  const storedUser = localStorage.getItem("renta_user");
  const [user, setUser] = useState<RentaUser>(storedUser ? JSON.parse(storedUser) : {});
  const [profileForm, setProfileForm] = useState({
    firstName: (storedUser ? JSON.parse(storedUser).firstName : "") || "",
    lastName: (storedUser ? JSON.parse(storedUser).lastName : "") || "",
    phone: (storedUser ? JSON.parse(storedUser).phone : "") || "",
  });
  const [passwordForm, setPasswordForm] = useState({ currentPassword: "", newPassword: "" });
  const [accountMessage, setAccountMessage] = useState("");
  const initial = user.firstName ? user.firstName.charAt(0).toUpperCase() : "T";

  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const [activeView, setActiveView] = useState<ActiveView>(() => { const requested = new URLSearchParams(window.location.search).get("view"); return requested === "settings" || requested === "notifications" ? requested : "discover"; });
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId>(() => (new URLSearchParams(window.location.search).get("section") as SettingsSectionId) || "account");

  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState(TYPE_OPTIONS[0]);
  const [priceFilter, setPriceFilter] = useState(PRICE_OPTIONS[0].label);
  const [capacityFilter, setCapacityFilter] = useState(CAPACITY_OPTIONS[0]);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [viewMode, setViewMode] = useState<"list" | "map">("list");

  const [filtersOpen, setFiltersOpen] = useState(false);
  const searchAreaRef = useRef<HTMLDivElement>(null);

  const [realListings, setRealListings] = useState<ApiListing[]>([]);
  const [realListingsLoading, setRealListingsLoading] = useState(true);
  const [realListingsError, setRealListingsError] = useState("");

  const [savedListings, setSavedListings] = useState<ApiListing[]>([]);
  const [savedLoading, setSavedLoading] = useState(false);
  const [savedError, setSavedError] = useState("");
  const [savedLoaded, setSavedLoaded] = useState(false);

  const [historyEntries, setHistoryEntries] = useState<HistoryEntry[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState("");
  const [historyLoaded, setHistoryLoaded] = useState(false);

  const [compareItems, setCompareItems] = useState<CompareItem[]>(loadCompare);
  const [myReservations, setMyReservations] = useState<Array<{
    _id: string;
    queueStatus: string;
    downPaymentAmount?: number;
    occupants?: number;
    intendedMoveIn?: string;
    paymentDeadlineAt?: string;
    unitId?: { _id?: string; title?: string; type?: string; barangay?: string; price?: number; imageUrl?: string };
  }>>([]);
  const [reservationMessage, setReservationMessage] = useState("");
  const notifications = useNotificationFeed();

  useEffect(() => {
    function loadReservations() {
      api.get("/reservations/mine", getAuthHeaders())
        .then((response) => setMyReservations(response.data.reservations ?? []))
        .catch((error) => setReservationMessage(error.response?.data?.message || "Couldn't load reservations."));
    }
    loadReservations();
    const timer = window.setInterval(loadReservations, 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const handle = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams({ limit: "50" });
        const q = query.trim();
        if (q) params.set("q", q);
        const response = await api.get(`/listings?${params.toString()}`);
        if (!cancelled) {
          setRealListings(response.data.listings);
          setRealListingsError("");
        }
      } catch {
        if (!cancelled) setRealListingsError("Couldn't load listings right now.");
      } finally {
        if (!cancelled) setRealListingsLoading(false);
      }
    }, 300);

    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [query]);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (searchAreaRef.current && !searchAreaRef.current.contains(event.target as Node)) {
        setFiltersOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    sessionStorage.setItem(COMPARE_KEY, JSON.stringify(compareItems));
  }, [compareItems]);

  useEffect(() => {
    // Loaded once on mount: the summary strip shows the saved count on Discover.
    if (savedLoaded) return;

    let cancelled = false;

    async function loadSaved() {
      try {
        setSavedLoading(true);
        const response = await api.get("/favorites", getAuthHeaders());
        if (!cancelled) setSavedListings(response.data.favorites);
      } catch {
        if (!cancelled) setSavedError("Couldn't load your saved listings.");
      } finally {
        if (!cancelled) {
          setSavedLoading(false);
          setSavedLoaded(true);
        }
      }
    }

    loadSaved();
    return () => {
      cancelled = true;
    };
  }, [savedLoaded]);

  useEffect(() => {
    if (activeView !== "history" || historyLoaded) return;

    let cancelled = false;

    async function loadHistory() {
      try {
        setHistoryLoading(true);
        const response = await api.get("/history", getAuthHeaders());
        if (!cancelled) setHistoryEntries(response.data.history);
      } catch {
        if (!cancelled) setHistoryError("Couldn't load your history.");
      } finally {
        if (!cancelled) {
          setHistoryLoading(false);
          setHistoryLoaded(true);
        }
      }
    }

    loadHistory();
    return () => {
      cancelled = true;
    };
  }, [activeView, historyLoaded]);

  const newListings = realListings.slice(0, 4);
  const popularListings = useMemo(
    () => [...realListings].sort((a, b) => b.transparency - a.transparency).slice(0, 4),
    [realListings]
  );
  const generalListings = realListings;

  function handleLogout() {
    localStorage.removeItem("renta_token");
    localStorage.removeItem("renta_user");
    sessionStorage.removeItem(COMPARE_KEY);
    navigate("/login");
  }

  function goToDiscover() {
    setActiveView("discover");
    setQuery("");
    setTypeFilter(TYPE_OPTIONS[0]);
    setPriceFilter(PRICE_OPTIONS[0].label);
    setCapacityFilter(CAPACITY_OPTIONS[0]);
    setVerifiedOnly(false);
    setHasSearched(false);
  }

  function goToView(view: ActiveView) {
    setActiveView(view);
  }

  function exploreType(type: string) {
    setActiveView("discover");
    setTypeFilter(type);
    setHasSearched(true);
  }

  /* ----- COMPARE ----- */

  function toggleCompare(listing: ApiListing) {
    setCompareItems((current) => {
      if (current.some((item) => item.id === listing._id)) {
        return current.filter((item) => item.id !== listing._id);
      }
      if (current.length >= COMPARE_LIMIT) return current;
      return [...current, { id: listing._id, title: listing.title }];
    });
  }

  function removeCompare(id: string) {
    setCompareItems((current) => current.filter((item) => item.id !== id));
  }

  function goCompare() {
    if (compareItems.length !== COMPARE_LIMIT) return;
    navigate(`/compare?a=${compareItems[0].id}&b=${compareItems[1].id}`);
  }

  const activePriceRange = PRICE_OPTIONS.find((p) => p.label === priceFilter) ?? PRICE_OPTIONS[0];

  const filteredListings = useMemo(() => {
    return realListings.filter((listing) => {
      const matchesType = typeFilter === "All types" || listing.type === typeFilter;
      const matchesPrice = listing.price >= activePriceRange.min && listing.price <= activePriceRange.max;
      const matchesCapacity =
        capacityFilter === "Any capacity" ||
        (capacityFilter === "1 person" && listing.capacity === 1) ||
        (capacityFilter === "2 people" && listing.capacity === 2) ||
        (capacityFilter === "3+ people" && listing.capacity >= 3);
      const matchesVerified = !verifiedOnly || listing.verified;

      return matchesType && matchesPrice && matchesCapacity && matchesVerified;
    });
  }, [realListings, typeFilter, activePriceRange, capacityFilter, verifiedOnly]);

  function handleSearchSubmit(event: React.FormEvent) {
    event.preventDefault();
    setHasSearched(true);
  }

  function clearFilters() {
    setQuery("");
    setTypeFilter(TYPE_OPTIONS[0]);
    setPriceFilter(PRICE_OPTIONS[0].label);
    setCapacityFilter(CAPACITY_OPTIONS[0]);
    setVerifiedOnly(false);
    setHasSearched(false);
  }

  function renderCard(listing: ApiListing, key: string, viewedAt?: string) {
    const selected = compareItems.some((item) => item.id === listing._id);
    const limitReached = !selected && compareItems.length >= COMPARE_LIMIT;

    return (
      <TenantListingCard
        key={key}
        listing={listing}
        note={viewedAt ? `Viewed ${formatRelativeTime(viewedAt)}` : undefined}
        compareSelected={selected}
        compareDisabled={limitReached}
        onToggleCompare={() => toggleCompare(listing)}
      />
    );
  }

  function renderListingRow(listings: ApiListing[]) {
    if (realListingsLoading) return <TenantCardSkeletons count={3} />;

    if (listings.length === 0) {
      return realListingsError
        ? <p className="tnv-notice" role="alert">{realListingsError}</p>
        : <p className="bracket-empty">No listings are live right now.</p>;
    }

    return <TenantCardGrid>{listings.map((listing) => renderCard(listing, listing._id))}</TenantCardGrid>;
  }

  function renderSavedView() {
    if (savedLoading) return <TenantCardSkeletons count={3} />;

    if (savedError) return <p className="tnv-notice" role="alert">{savedError}</p>;

    if (savedListings.length === 0) {
      return (
        <TenantEmptyState
          icon={<IconHeart />}
          text="Save a listing with the heart on its page, and it will wait for you here."
          actionLabel="Browse listings"
          onAction={goToDiscover}
        />
      );
    }

    return <TenantCardGrid>{savedListings.map((listing) => renderCard(listing, listing._id))}</TenantCardGrid>;
  }

  function renderHistoryView() {
    if (historyLoading) return <TenantCardSkeletons count={3} />;

    if (historyError) return <p className="tnv-notice" role="alert">{historyError}</p>;

    // Skip entries whose listing no longer exists (e.g. after re-seeding)
    const validEntries = historyEntries.filter(
      (entry): entry is HistoryEntry & { listing: ApiListing } => entry.listing !== null
    );

    if (validEntries.length === 0) {
      return (
        <TenantEmptyState
          icon={<IconClock />}
          text="Listings you open will appear here, so you can find them again."
          actionLabel="Browse listings"
          onAction={goToDiscover}
        />
      );
    }

    return (
      <TenantCardGrid>
        {validEntries.map((entry) =>
          renderCard(entry.listing, `${entry.listing._id}-${entry.viewedAt}`, entry.viewedAt)
        )}
      </TenantCardGrid>
    );
  }

  async function saveProfile(event: FormEvent) {
    event.preventDefault();
    setAccountMessage("");
    try {
      const response = await api.patch("/auth/me", profileForm, getAuthHeaders());
      const next = { ...user, ...response.data.user, role: user.role };
      localStorage.setItem("renta_user", JSON.stringify(next));
      setUser(next);
      setAccountMessage(response.data.message || "Profile updated.");
    } catch (error: unknown) {
      setAccountMessage(apiErrorMessage(error, "Couldn't update your profile."));
    }
  }

  async function savePassword(event: FormEvent) {
    event.preventDefault();
    setAccountMessage("");
    try {
      const response = await api.patch("/auth/password", passwordForm, getAuthHeaders());
      setPasswordForm({ currentPassword: "", newPassword: "" });
      setAccountMessage(response.data.message || "Password updated.");
    } catch (error: unknown) {
      setAccountMessage(apiErrorMessage(error, "Couldn't change your password."));
    }
  }

  function renderAccountView() {
    return (
      <div className="profile-card">
        <div className="profile-header">
          <div className="profile-avatar">{initial}</div>
          <div>
            <p className="profile-name">
              {user.firstName ? `${user.firstName} ${user.lastName ?? ""}` : "Tenant"}
            </p>
            <p className="profile-role">Tenant account</p>
          </div>
        </div>

        <div className="profile-row">
          <span className="profile-label">Email</span>
          <span className="profile-value">{user.email ?? "—"}</span>
        </div>

        <form onSubmit={saveProfile}>
          <input value={profileForm.firstName} onChange={(event) => setProfileForm({ ...profileForm, firstName: event.target.value })} placeholder="First name" required />
          <input value={profileForm.lastName} onChange={(event) => setProfileForm({ ...profileForm, lastName: event.target.value })} placeholder="Last name" required />
          <input value={profileForm.phone} onChange={(event) => setProfileForm({ ...profileForm, phone: event.target.value })} placeholder="09XXXXXXXXX" required />
          <button type="submit">Save profile</button>
        </form>

        <form onSubmit={savePassword}>
          <input type="password" value={passwordForm.currentPassword} onChange={(event) => setPasswordForm({ ...passwordForm, currentPassword: event.target.value })} placeholder="Current password" required />
          <input type="password" value={passwordForm.newPassword} onChange={(event) => setPasswordForm({ ...passwordForm, newPassword: event.target.value })} placeholder="New password" required />
          <button type="submit">Change password</button>
        </form>

        {accountMessage && <p>{accountMessage}</p>}

        <button className="profile-logout-btn" onClick={handleLogout}>
          Log out
        </button>
      </div>
    );
  }

  const explorableTypes = TYPE_OPTIONS.filter((t) => t !== "All types");

  async function startCheckout(reservationId: string) {
    try {
      const response = await api.post("/payments/checkout", { reservationId }, getAuthHeaders());
      const checkoutUrl = String(response.data.checkoutUrl || "");
      const checkout = new URL(checkoutUrl, window.location.origin);
      if (checkout.pathname.startsWith("/pay/mock/")) {
        navigate(`${checkout.pathname}${checkout.search}${checkout.hash}`);
      } else {
        window.location.assign(checkoutUrl);
      }
    } catch (error: unknown) {
      setReservationMessage(apiErrorMessage(error, "Couldn't start payment."));
    }
  }

  function cancelReservation(reservationId: string) {
    return api.patch(`/reservations/${reservationId}/cancel`, {}, getAuthHeaders()).then(() => setMyReservations((current) => current.map((item) => item._id === reservationId ? { ...item, queueStatus: "cancelled" } : item)));
  }

  function reservationAmount(reservation: (typeof myReservations)[number]) {
    return reservation.downPaymentAmount || reservation.unitId?.price || 0;
  }

  function formatDay(value?: string) {
    if (!value) return "";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("en-PH", { month: "short", day: "numeric", year: "numeric" });
  }

  const activeRequests = myReservations.filter((item) => item.queueStatus === "queued" || item.queueStatus === "payment_pending");
  const paymentsDue = myReservations
    .filter((item) => item.queueStatus === "payment_pending" && reservationAmount(item) > 0)
    .sort((a, b) => (a.paymentDeadlineAt ? Date.parse(a.paymentDeadlineAt) : Infinity) - (b.paymentDeadlineAt ? Date.parse(b.paymentDeadlineAt) : Infinity));
  const nextPayment = paymentsDue[0];
  const paymentRows = myReservations.filter((item) => (item.queueStatus === "payment_pending" || item.queueStatus === "confirmed") && reservationAmount(item) > 0);

  const summaryItems: SummaryItem[] = [];
  if (savedLoaded && !savedError && savedListings.length > 0) {
    summaryItems.push({ key: "saved", label: "Saved listings", value: String(savedListings.length), onOpen: () => goToView("saved") });
  }
  if (activeRequests.length > 0) {
    summaryItems.push({
      key: "requests",
      label: "Active requests",
      value: String(activeRequests.length),
      detail: activeRequests.length === 1 ? "1 waiting on you or the owner" : `${activeRequests.length} waiting on you or the owner`,
      onOpen: () => goToView("reservations"),
    });
  }
  if (nextPayment) {
    const due = formatDay(nextPayment.paymentDeadlineAt);
    summaryItems.push({
      key: "payment",
      label: "Next payment due",
      value: peso(reservationAmount(nextPayment)),
      detail: [nextPayment.unitId?.title, due ? `due ${due}` : ""].filter(Boolean).join(" · "),
      onOpen: () => goToView("reservations"),
    });
  }

  return (
    <div className="yt-shell">
      <header className="yt-topbar">
        <button className="yt-hamburger" onClick={() => setSidebarExpanded((v) => !v)} aria-label="Toggle menu">
          <IconMenu />
        </button>
        <button className="yt-logo" onClick={goToDiscover}>
          <span className="logo-circle">R.</span>
          <span className="yt-logo-text">RENTA</span>
        </button>
      </header>

      <div className="yt-body">
        <aside className={sidebarExpanded ? "yt-sidebar expanded" : "yt-sidebar"}>
          <div className="yt-sidebar-section">
            <button
              className={activeView === "discover" ? "yt-sidebar-item active" : "yt-sidebar-item"}
              onClick={goToDiscover}
            >
              <IconHome />
              {sidebarExpanded && <span>Discover</span>}
            </button>
          </div>

          <div className="yt-sidebar-divider" />

          <div className="yt-sidebar-section">
            {sidebarExpanded && <span className="yt-sidebar-label">You</span>}
            <button
              className={activeView === "saved" ? "yt-sidebar-item active" : "yt-sidebar-item"}
              onClick={() => goToView("saved")}
            >
              <IconHeart />
              {sidebarExpanded && <span>Saved</span>}
            </button>
            <button
              className={activeView === "history" ? "yt-sidebar-item active" : "yt-sidebar-item"}
              onClick={() => goToView("history")}
            >
              <IconClock />
              {sidebarExpanded && <span>History</span>}
            </button>
            <button
              className={activeView === "reservations" ? "yt-sidebar-item active" : "yt-sidebar-item"}
              onClick={() => goToView("reservations")}
            >
              <IconClock />
              {sidebarExpanded && <span>Reservations</span>}
            </button>
            <button
              className={activeView === "notifications" ? "yt-sidebar-item active" : "yt-sidebar-item"}
              onClick={() => goToView("notifications")}
            >
              <IconBell />
              {sidebarExpanded && <span>Notifications{notifications.unread > 0 ? ` (${notifications.unread})` : ""}</span>}
            </button>
            <button className={activeView === "settings" ? "yt-sidebar-item active" : "yt-sidebar-item"} onClick={() => goToView("settings")}><IconSettings />{sidebarExpanded && <span>Settings</span>}</button>
          </div>

          <div className="yt-sidebar-divider" />

          <div className="yt-sidebar-section">
            {sidebarExpanded && <span className="yt-sidebar-label">Explore</span>}
            {explorableTypes.map((type) => {
              const TypeIcon = TYPE_ICONS[type] ?? IconDoor;
              return (
                <button key={type} className="yt-sidebar-item" onClick={() => exploreType(type)}>
                  <TypeIcon />
                  {sidebarExpanded && <span>{type}</span>}
                </button>
              );
            })}
          </div>

          <div className="yt-sidebar-section yt-sidebar-bottom">
            <button className="yt-sidebar-item" onClick={handleLogout}>
              <IconPower />
              {sidebarExpanded && <span>Log out</span>}
            </button>
          </div>
        </aside>

        <main className="dash-main">
          {activeView === "discover" && (
            <>
              <header className="dash-topbar" ref={searchAreaRef}>
                <div className="search-align-row">
                  <form
                    className="dash-search"
                    onSubmit={handleSearchSubmit}
                    onClick={() => setFiltersOpen(true)}
                  >
                    <span className="search-icon">🔍</span>
                    <input
                      type="text"
                      placeholder="Search barangay, landmark, or type"
                      value={query}
                      onFocus={() => setFiltersOpen(true)}
                      onChange={(event) => {
                        setQuery(event.target.value);
                        setHasSearched(true);
                      }}
                    />
                    {query && (
                      <button
                        type="button"
                        className="search-clear"
                        onClick={(event) => {
                          event.stopPropagation();
                          setQuery("");
                        }}
                        aria-label="Clear search"
                      >
                        ×
                      </button>
                    )}
                  </form>
                </div>

                {filtersOpen && (
                  <div className="filter-row">
                    <select value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setHasSearched(true); }}>
                      {TYPE_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
                    </select>

                    <select value={priceFilter} onChange={(e) => { setPriceFilter(e.target.value); setHasSearched(true); }}>
                      {PRICE_OPTIONS.map((option) => <option key={option.label} value={option.label}>{option.label}</option>)}
                    </select>

                    <select value={capacityFilter} onChange={(e) => { setCapacityFilter(e.target.value); setHasSearched(true); }}>
                      {CAPACITY_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
                    </select>

                    <button
                      type="button"
                      className={verifiedOnly ? "filter-pill active" : "filter-pill"}
                      onClick={() => { setVerifiedOnly(!verifiedOnly); setHasSearched(true); }}
                    >
                      Verified owners only
                    </button>

                    {hasSearched && (
                      <button type="button" className="filter-clear" onClick={clearFilters}>
                        Clear all
                      </button>
                    )}
                  </div>
                )}
              </header>

              {hasSearched ? (
                <section className="search-results" id="search-results-section">
                  <div className="results-heading">
                    <h2>{filteredListings.length} {filteredListings.length === 1 ? "match" : "matches"}</h2>

                    <div className="view-toggle">
                      <button className={viewMode === "list" ? "toggle-btn active" : "toggle-btn"} onClick={() => setViewMode("list")}>List</button>
                      <button className={viewMode === "map" ? "toggle-btn active" : "toggle-btn"} onClick={() => setViewMode("map")}>Map</button>
                    </div>
                  </div>

                  {filteredListings.length === 0 ? (
                    <div className="empty-state">
                      <div className="empty-icon">🔍</div>
                      <p className="empty-title">No matches found</p>
                      <p className="empty-text">Try a different search term or clear your filters.</p>
                    </div>
                  ) : viewMode === "list" ? (
                    <TenantCardGrid>
                      {filteredListings.map((listing) => renderCard(listing, listing._id))}
                    </TenantCardGrid>
                  ) : (
                    <div className="map-split">
                      <div className="map-list-column">
                        {filteredListings.map((listing) => (
                          <div className="compact-card" key={listing._id}>
                            {listing.verified && <span className="compact-verified">Verified</span>}
                            <h4>{listing.title}</h4>
                            <span className="compact-meta">{listing.type} · Brgy. {listing.barangay}</span>
                            <span className="compact-price">₱{listing.price.toLocaleString()}/mo</span>
                          </div>
                        ))}
                      </div>

                      <div className="map-container-wrap">
                        <span className="map-badge">Calapan City · Approximate map</span>
                        <MapContainer center={CALAPAN_CENTER} zoom={14} minZoom={13} maxZoom={18} scrollWheelZoom={true} style={{ height: "500px", width: "100%", borderRadius: "18px" }}>
                          <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
                          <LockToCalapan />
                          {filteredListings.map((listing) => (
                            <Marker key={listing._id} position={[listing.lat, listing.lng]} icon={createPinIcon(listing.verified)}>
                              <Tooltip direction="top" offset={[0, -34]} opacity={1} className="listing-tooltip">
                                <strong>{listing.title}</strong><br />
                                {listing.type} · Brgy. {listing.barangay}<br />
                                ₱{listing.price.toLocaleString()}/mo
                              </Tooltip>
                            </Marker>
                          ))}
                        </MapContainer>
                      </div>
                    </div>
                  )}
                </section>
              ) : (
                <>
                  <div className="dash-welcome">
                    <p className="dash-eyebrow">TENANT DASHBOARD</p>
                    <h1>Welcome back{user.firstName ? `, ${user.firstName}` : ""}.</h1>
                    <p className="dash-subtext">Browse what's live on RENTA right now.</p>
                  </div>

                  <TenantSummaryStrip items={summaryItems} />

                  <section className="listing-bracket">
                    <div className="bracket-heading">
                      <h2>New</h2>
                      <span className="bracket-sub">Most recently added</span>
                    </div>
                    {renderListingRow(newListings)}
                  </section>

                  <section className="listing-bracket">
                    <div className="bracket-heading">
                      <h2>Popular</h2>
                      <span className="bracket-sub">Ranked by transparency score</span>
                    </div>
                    {renderListingRow(popularListings)}
                  </section>

                  <section className="listing-bracket">
                    <div className="bracket-heading">
                      <h2>General</h2>
                      <span className="bracket-sub">All active listings</span>
                    </div>
                    {renderListingRow(generalListings)}
                  </section>
                </>
              )}
            </>
          )}

          {activeView === "saved" && (
            <>
              <div className="dash-welcome">
                <p className="dash-eyebrow">YOUR LISTINGS</p>
                <h1>Saved</h1>
                <p className="dash-subtext">Listings you've bookmarked for later.</p>
              </div>
              {renderSavedView()}
            </>
          )}

          {activeView === "history" && (
            <>
              <div className="dash-welcome">
                <p className="dash-eyebrow">YOUR LISTINGS</p>
                <h1>History</h1>
                <p className="dash-subtext">Listings you've recently viewed.</p>
              </div>
              {renderHistoryView()}
            </>
          )}

          {activeView === "reservations" && (
            <>
              <div className="dash-welcome">
                <p className="dash-eyebrow">YOUR STAYS</p>
                <h1>My reservations</h1>
                <p className="dash-subtext">Requests you have sent, and the down payments that go with them.</p>
              </div>
              {reservationMessage && <p className="tnv-notice" role="alert">{reservationMessage}</p>}

              <h2 className="tnv-section-title">Requests</h2>
              {myReservations.length === 0 ? (
                <TenantEmptyState
                  icon={<IconDoor />}
                  text="When you request a stay from a listing, you can follow it here."
                  actionLabel="Find a place"
                  onAction={goToDiscover}
                />
              ) : (
                <div className="tnv-res-list">
                  {myReservations.map((reservation) => {
                    const listing = reservation.unitId;
                    const amount = reservationAmount(reservation);
                    const moveIn = formatDay(reservation.intendedMoveIn);
                    const due = formatDay(reservation.paymentDeadlineAt);
                    return (
                      <article key={reservation._id} className="tnv-res">
                        <div className="tnv-res-photo">
                          <ListingImage src={listing?.imageUrl} alt={listing?.title || "Listing"} />
                        </div>
                        <div>
                          <div className="tnv-res-head">
                            <h3>{listing?.title || "Listing"}</h3>
                            <StatusBadge kind="reservation" status={reservation.queueStatus} />
                          </div>
                          <p className="tnv-res-meta">
                            {[listing?.barangay, listing?.type, moveIn ? `move-in ${moveIn}` : ""].filter(Boolean).join(" · ") || "Calapan City"}
                          </p>
                          {reservation.queueStatus === "payment_pending" && amount > 0 && (
                            <p className="tnv-res-meta">Down payment {peso(amount)}{due ? ` · due ${due}` : ""}</p>
                          )}
                          <div className="tnv-res-actions">
                            {reservation.queueStatus === "payment_pending" && (
                              <button type="button" className="tnv-button" onClick={() => startCheckout(reservation._id)}>
                                Pay down payment
                              </button>
                            )}
                            {(reservation.queueStatus === "queued" || reservation.queueStatus === "payment_pending") && (
                              <button type="button" className="tnv-button secondary" onClick={() => cancelReservation(reservation._id)}>
                                Cancel
                              </button>
                            )}
                            {reservation.queueStatus === "confirmed" && (
                              <button type="button" className="tnv-button secondary" onClick={() => printReservationReceipt(reservation, listing, amount, user)}>
                                Print receipt
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}

              <h2 className="tnv-section-title">Payments</h2>
              {paymentRows.length === 0 ? (
                <TenantEmptyState
                  icon={<IconLayers />}
                  text="You pay a down payment only after an owner accepts your request."
                  actionLabel="Find a place"
                  onAction={goToDiscover}
                />
              ) : (
                <div className="tnv-res-list">
                  {paymentRows.map((reservation) => {
                    const due = formatDay(reservation.paymentDeadlineAt);
                    return (
                      <article key={`pay-${reservation._id}`} className="tnv-res">
                        <div className="tnv-res-photo">
                          <ListingImage src={reservation.unitId?.imageUrl} alt={reservation.unitId?.title || "Listing"} />
                        </div>
                        <div>
                          <div className="tnv-res-head">
                            <h3>{peso(reservationAmount(reservation))}</h3>
                            <StatusBadge kind="payment" status={reservation.queueStatus === "confirmed" ? "paid" : "pending"} />
                          </div>
                          <p className="tnv-res-meta">
                            Down payment · {reservation.unitId?.title || "Listing"}
                            {reservation.queueStatus === "payment_pending" && due ? ` · due ${due}` : ""}
                          </p>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {activeView === "notifications" && (
            <>
              <div className="dash-welcome">
                <p className="dash-eyebrow">YOUR LISTINGS</p>
                <h1>Notifications</h1>
              </div>
              <NotificationList items={notifications.items} onRead={notifications.markRead} />
            </>
          )}

          {activeView === "account" && (
            <>
              <div className="dash-welcome">
                <p className="dash-eyebrow">YOUR LISTINGS</p>
                <h1>Account</h1>
                <p className="dash-subtext">Your RENTA profile.</p>
              </div>
              {renderAccountView()}
            </>
          )}

          {activeView === "settings" && <SettingsPage role="tenant" section={settingsSection} onSectionChange={setSettingsSection} onNavigate={goToView} />}
        </main>
      </div>

      <CompareBar
        items={compareItems}
        onRemove={removeCompare}
        onClear={() => setCompareItems([])}
        onCompare={goCompare}
      />
    </div>
  );
}

export default TenantDashboard;