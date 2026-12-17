import { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import SettingsPage, { type SettingsSectionId } from "./settings/SettingsPage";
import OwnerRatings from "./owner/OwnerRatings";
import api from "../services/api";
import { apiErrorMessage } from "../lib/apiError";
import OwnerVerificationPanel from "../components/OwnerVerificationPanel";
import BarangayPinMap from "../components/BarangayPinMap";
import { NotificationList } from "../components/NotificationList";
import { useNotificationFeed } from "../components/useNotificationFeed";
import PhoneTour from "../components/PhoneTour";
import ConfirmDialog from "../components/ConfirmDialog";
import "./OwnerDashboard.css";
import "./owner/ownerCalapan.css";
import "./dashboardPolish.css";
import { StatusBadge } from "../components/ui/Badge";
import { OwnerCardSkeletons, OwnerEmptyState, OwnerNextSteps, type NextStep } from "./owner/OwnerViewParts";
import { mediaUrl } from "../lib/media";

interface RentaUser {
  firstName?: string;
  lastName?: string;
  email?: string;
  role?: string;
  status?: string;
}

interface OwnerListing {
  _id: string;
  title: string;
  type: string;
  barangay: string;
  price: number;
  capacity: number;
  verified: boolean;
  available: boolean;
  description: string;
  imageUrl?: string;
  panoramaUrl?: string;
  panoramas?: { label: string; url: string }[];
  reviewNote?: string;
  lat?: number;
  lng?: number;
  amenities?: string[];
  houseRules?: string[];
}

type ActiveView = "listings" | "reservations" | "notifications" | "account" | "settings" | "ratings";
type ListingFilter = "all" | "verified" | "pending" | "available" | "occupied";
const TYPE_OPTIONS = ["Private room", "Studio unit", "1BR unit", "2BR unit", "Bedspace"];

const FILTER_LABELS: Record<ListingFilter, string> = {
  all: "My listings",
  verified: "Verified listings",
  pending: "Pending review",
  available: "Available listings",
  occupied: "Occupied listings",
};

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
function IconCalendar() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <line x1="3" y1="10" x2="21" y2="10" />
      <line x1="8" y1="3" x2="8" y2="7" />
      <line x1="16" y1="3" x2="16" y2="7" />
    </svg>
  );
}
function IconCheckCircle() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12.5l3 3 5-6" />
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
function IconDoor() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="5" y="3" width="14" height="18" rx="1" />
      <circle cx="14" cy="12" r="0.8" fill="currentColor" stroke="none" />
    </svg>
  );
}
function IconLock() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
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
function IconStar() {
  return <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9L12 3z" /></svg>;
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

function OwnerDashboard() {
  const navigate = useNavigate();

  const storedUser = localStorage.getItem("renta_user");
  const user: RentaUser = storedUser ? JSON.parse(storedUser) : {};
  const initial = user.firstName ? user.firstName.charAt(0).toUpperCase() : "O";

  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const [activeView, setActiveView] = useState<ActiveView>(() => { const requested = new URLSearchParams(window.location.search).get("view"); return requested === "settings" || requested === "notifications" ? requested : "listings"; });
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId>(() => (new URLSearchParams(window.location.search).get("section") as SettingsSectionId) || "account");
  const [listingFilter, setListingFilter] = useState<ListingFilter>("all");
  const [showForm, setShowForm] = useState(false);
  const [, setUserVersion] = useState(0);

  const [listings, setListings] = useState<OwnerListing[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Form state
  const [title, setTitle] = useState("");
  const [type, setType] = useState(TYPE_OPTIONS[0]);
  const [barangay, setBarangay] = useState("");
  const [barangays, setBarangays] = useState<string[]>([]);
  const [pinLat, setPinLat] = useState<number | null>(null);
  const [pinLng, setPinLng] = useState<number | null>(null);
  const [pinHint, setPinHint] = useState("Choose a barangay, then click inside Calapan to place the pin.");
  const [price, setPrice] = useState("");
  const [capacity, setCapacity] = useState("");
  const [description, setDescription] = useState("");
  const [amenitiesText, setAmenitiesText] = useState("");
  const [houseRulesText, setHouseRulesText] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [panoramaDrafts, setPanoramaDrafts] = useState<{ label: string; url: string; file: File | null }[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [phoneTour, setPhoneTour] = useState<{ id: string; title: string } | null>(null);
  const notifications = useNotificationFeed();
  const [submitting, setSubmitting] = useState(false);
  const [formMessage, setFormMessage] = useState("");
  const [reservations, setReservations] = useState<Array<{
    _id: string;
    queueStatus: string;
    occupants: number;
    intendedMoveIn: string;
    requestedMoveOut?: string;
    notes?: string;
    queuePosition?: number | null;
    tenantId?: { firstName?: string; lastName?: string; email?: string };
    unitId?: { title?: string };
  }>>([]);
  const [reservationNotes, setReservationNotes] = useState<Record<string, string>>({});
  const [reservationMessage, setReservationMessage] = useState("");
  const [listingReviews, setListingReviews] = useState<Record<string, {
    count: number;
    average: number;
    reviews: { tenantName: string; rating: number; comment: string }[];
  }>>({});
  const [confirm, setConfirm] = useState<{
    title: string;
    message: string;
    tone?: "danger" | "primary";
    noteRequired?: boolean;
    confirmLabel?: string;
    onConfirm: (note: string) => Promise<void>;
  } | null>(null);
  const [confirmNote, setConfirmNote] = useState("");
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [confirmError, setConfirmError] = useState("");

  const getAuthHeaders = useCallback(() => {
    const token = localStorage.getItem("renta_token");
    return { headers: { Authorization: `Bearer ${token}` } };
  }, []);

  const loadListingReviews = useCallback(async () => {
    try {
      const response = await api.get("/reviews/mine", getAuthHeaders());
      const map: Record<string, { count: number; average: number; reviews: { tenantName: string; rating: number; comment: string }[] }> = {};
      for (const row of response.data.listings ?? []) {
        map[String(row.listingId)] = {
          count: row.count,
          average: row.average,
          reviews: row.reviews ?? [],
        };
      }
      setListingReviews(map);
    } catch {
      setListingReviews({});
    }
  }, [getAuthHeaders]);

  const loadMyListings = useCallback(async () => {
    try {
      const response = await api.get("/listings/mine", getAuthHeaders());
      setListings(response.data.listings);
      await loadListingReviews();
    } catch (err: unknown) {
      setError(apiErrorMessage(err, "Couldn't load your listings."));
    } finally {
      setLoading(false);
    }
  }, [getAuthHeaders, loadListingReviews]);

  useEffect(() => {
    let active = true;
    api.get("/listings/mine", getAuthHeaders())
      .then(async (response) => {
        if (!active) return;
        setListings(response.data.listings ?? []);
        await loadListingReviews();
      })
      .catch((error: unknown) => { if (active) setError(apiErrorMessage(error, "Couldn't load your listings.")); })
      .finally(() => { if (active) setLoading(false); });
    api.get("/listings/barangays")
      .then((response) => { if (active) setBarangays(response.data.barangays ?? []); })
      .catch(() => { if (active) setFormMessage("Couldn't load the Calapan barangay list."); });
    return () => { active = false; };
  }, [getAuthHeaders, loadListingReviews]);

  useEffect(() => {
    function loadReservations() {
      api.get("/reservations/owner", getAuthHeaders())
        .then((response) => setReservations(response.data.reservations ?? []))
        .catch((err) => setReservationMessage(err.response?.data?.message || "Couldn't load reservations."));
    }
    // Loaded on mount too: the "What to do next" strip counts open requests and payments waiting.
    loadReservations();
    const timer = window.setInterval(loadReservations, 30000);
    return () => window.clearInterval(timer);
  }, [activeView, getAuthHeaders]);

  function handleLogout() {
    localStorage.removeItem("renta_token");
    localStorage.removeItem("renta_user");
    navigate("/login");
  }

  function goToListings(filter: ListingFilter) {
    setActiveView("listings");
    setListingFilter(filter);
  }

  function goToView(view: ActiveView) {
    setActiveView(view);
  }

  async function handleBarangayChange(name: string) {
    setBarangay(name);
    setPinLat(null);
    setPinLng(null);
    if (!name) {
      setPinHint("Choose a barangay, then click inside Calapan to place the pin.");
      return;
    }

    setPinHint("Finding that barangay on the map...");
    try {
      const response = await api.get("/listings/barangay-center", { params: { name } });
      setPinLat(response.data.lat);
      setPinLng(response.data.lng);
      setPinHint("The pin starts at the barangay. Click inside the city outline to move it to the exact house.");
    } catch {
      setPinHint("Click inside the city outline. The barangay center could not be loaded.");
    }
  }

  function resetForm() {
    setTitle("");
    setType(TYPE_OPTIONS[0]);
    setBarangay("");
    setPinLat(null);
    setPinLng(null);
    setPinHint("Choose a barangay, then click inside Calapan to place the pin.");
    setPrice("");
    setCapacity("");
    setDescription("");
    setAmenitiesText("");
    setHouseRulesText("");
    setImageUrl("");
    setPhotoFile(null);
    setPanoramaDrafts([]);
    setEditingId(null);
    setFormMessage("");
  }

  function openEditor(listing: OwnerListing) {
    setEditingId(listing._id);
    setTitle(listing.title);
    setType(listing.type);
    setBarangay(listing.barangay);
    setPinLat(listing.lat ?? null);
    setPinLng(listing.lng ?? null);
    setPinHint("Move the pin if the location should change.");
    setPrice(String(listing.price));
    setCapacity(String(listing.capacity));
    setDescription(listing.description);
    setAmenitiesText((listing.amenities ?? []).join(", "));
    setHouseRulesText((listing.houseRules ?? []).join(", "));
    setImageUrl(listing.imageUrl ?? "");
    setPhotoFile(null);
    setPanoramaDrafts((listing.panoramas ?? []).map((room) => ({ label: room.label, url: room.url, file: null })));
    setFormMessage("");
    setShowForm(true);
  }

  function promptRemoveListing(id: string) {
    setConfirmNote("");
    setConfirmError("");
    setConfirm({
      title: "Remove listing",
      message: "Remove this listing from Discover and search? All active reservations will be cancelled. Any completed payment will be flagged for refund handling. Reservation history will be kept.",
      tone: "danger",
      confirmLabel: "Remove",
      onConfirm: async () => {
        await api.delete(`/listings/${id}`, getAuthHeaders());
        setConfirm(null);
        loadMyListings();
      },
    });
  }

  async function handleCreateListing(event: React.FormEvent) {
    event.preventDefault();
    setFormMessage("");

    if (Number(price) <= 0 || Number(capacity) <= 0) {
      setFormMessage("Price and capacity must be positive numbers.");
      return;
    }

    if (!barangay || pinLat == null || pinLng == null) {
      setFormMessage("Choose a barangay and click the map to place the pin.");
      return;
    }

    try {
      setSubmitting(true);
      let photo = imageUrl.trim();
      if (photoFile) {
        const body = new FormData();
        body.append("photo", photoFile);
        const uploaded = await api.post("/listings/photo", body, getAuthHeaders());
        photo = uploaded.data.imageUrl;
      }
      if (!photo) {
        setFormMessage("Upload a photo or paste a photo link.");
        return;
      }

      const panoramas = [];
      for (const room of panoramaDrafts) {
        const label = room.label.trim();
        if (!label && !room.file && !room.url) continue;
        if (!label) {
          setFormMessage("Each 360° photo needs a room name.");
          return;
        }
        let url = room.url;
        if (room.file) {
          const body = new FormData();
          body.append("photo", room.file);
          const uploaded = await api.post("/listings/panorama", body, getAuthHeaders());
          url = uploaded.data.imageUrl;
        }
        if (!url) {
          setFormMessage("Add a 360° photo for each room.");
          return;
        }
        panoramas.push({ label, url });
      }

      const payload = {
          title,
          type,
          barangay,
          lat: pinLat,
          lng: pinLng,
          price: Number(price),
          capacity: Number(capacity),
          description,
          amenities: amenitiesText.split(",").map((a) => a.trim()).filter(Boolean),
          houseRules: houseRulesText.split(",").map((r) => r.trim()).filter(Boolean),
          ownerName: `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim(),
          imageUrl: photo,
          panoramas,
      };
      const response = editingId
        ? await api.put(`/listings/${editingId}`, payload, getAuthHeaders())
        : await api.post("/listings", payload, getAuthHeaders());
      setFormMessage(response.data.message || "");

      resetForm();
      setShowForm(false);
      loadMyListings();
    } catch (err: unknown) {
      setFormMessage(apiErrorMessage(err, "Failed to create listing."));
    } finally {
      setSubmitting(false);
    }
  }

  const isPending = user.status === "pending";

  const visibleListings = listings.filter((listing) => {
    if (listingFilter === "verified") return listing.verified;
    if (listingFilter === "pending") return !listing.verified;
    if (listingFilter === "available") return listing.available;
    if (listingFilter === "occupied") return !listing.available;
    return true;
  });

  function openNewListing() {
    resetForm();
    setShowForm(true);
  }

  const pendingReview = listings.filter((listing) => !listing.verified && !listing.reviewNote);
  const needsEdits = listings.filter((listing) => !listing.verified && Boolean(listing.reviewNote));
  const openRequests = reservations.filter((reservation) => reservation.queueStatus === "queued");
  const paymentsWaiting = reservations.filter((reservation) => reservation.queueStatus === "payment_pending");

  const nextSteps: NextStep[] = [];
  if (needsEdits.length > 0) {
    nextSteps.push({
      key: "edits",
      tone: "bad",
      count: needsEdits.length,
      title: needsEdits.length === 1 ? "Listing needs edits" : "Listings need edits",
      text: "A reviewer disapproved these. Fix what the note asks, then save to send them back for review.",
      actionLabel: "Show listings",
      onAction: () => goToListings("pending"),
      items: needsEdits.slice(0, 3).map((listing) => ({
        id: listing._id,
        title: listing.title,
        note: listing.reviewNote ?? "",
        onEdit: () => openEditor(listing),
      })),
    });
  }
  if (openRequests.length > 0) {
    nextSteps.push({
      key: "requests",
      tone: "warn",
      count: openRequests.length,
      title: openRequests.length === 1 ? "Reservation request to answer" : "Reservation requests to answer",
      text: "Approve to let the tenant pay the down payment, or disapprove with a comment.",
      actionLabel: "Review requests",
      onAction: () => goToView("reservations"),
    });
  }
  if (paymentsWaiting.length > 0) {
    nextSteps.push({
      key: "payments",
      tone: "info",
      count: paymentsWaiting.length,
      title: paymentsWaiting.length === 1 ? "Payment waiting" : "Payments waiting",
      text: "You approved these requests. The tenant still has to pay the down payment.",
      actionLabel: "View reservations",
      onAction: () => goToView("reservations"),
    });
  }
  if (pendingReview.length > 0) {
    nextSteps.push({
      key: "review",
      tone: "info",
      count: pendingReview.length,
      title: pendingReview.length === 1 ? "Listing in review" : "Listings in review",
      text: "An administrator checks each listing before tenants can see it. Nothing to do yet.",
      actionLabel: "Show pending listings",
      onAction: () => goToListings("pending"),
    });
  }

  function renderListingsView() {
    return (
      <>
        <div className="odash-header">
          <div>
            <p className="odash-eyebrow">OWNER DASHBOARD</p>
            <h1>
              {listingFilter === "all"
                ? `Welcome back${user.firstName ? `, ${user.firstName}` : ""}.`
                : FILTER_LABELS[listingFilter]}
            </h1>
          </div>
          <button className="odash-new-btn" onClick={() => { if (showForm) { setShowForm(false); resetForm(); } else { resetForm(); setShowForm(true); } }}>
            {showForm ? "Cancel" : "+ New listing"}
          </button>
        </div>

        {isPending && (
          <div className="odash-pending-banner">
            <strong>Your owner account is pending verification.</strong> You can still create
            listings, but they won't be visible to tenants until an administrator verifies your
            account and approves each listing.
          </div>
        )}

        {listingFilter === "all" && !showForm && <OwnerNextSteps steps={nextSteps} />}

        {showForm && (
          <form className="odash-form" onSubmit={handleCreateListing}>
            <h2>{editingId ? "Edit listing" : "Create a new listing"}</h2>

            <div className="odash-form-row">
              <div className="odash-form-group">
                <label>Title</label>
                <input value={title} onChange={(e) => setTitle(e.target.value)} required />
              </div>
              <div className="odash-form-group">
                <label>Type</label>
                <select value={type} onChange={(e) => setType(e.target.value)}>
                  {TYPE_OPTIONS.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
            </div>

            <div className="odash-form-row">
              <div className="odash-form-group">
                <label>Barangay in Calapan</label>
                <select value={barangay} onChange={(e) => handleBarangayChange(e.target.value)} required>
                  <option value="">Select a barangay</option>
                  {barangays.map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
              </div>
              <div className="odash-form-group">
                <label>Monthly price (₱)</label>
                <input type="number" min="1" value={price} onChange={(e) => setPrice(e.target.value)} required />
              </div>
              <div className="odash-form-group">
                <label>Capacity</label>
                <input type="number" min="1" value={capacity} onChange={(e) => setCapacity(e.target.value)} required />
              </div>
            </div>

            <div className="odash-map">
              <BarangayPinMap
                lat={pinLat}
                lng={pinLng}
                onPick={(lat, lng) => {
                  setPinLat(lat);
                  setPinLng(lng);
                  setPinHint("Pin placed inside Calapan. Click again if you need to move it.");
                }}
                onOutside={() => {
                  setPinHint("That spot is outside Calapan City. Keep the pin inside the city.");
                }}
              />
            </div>
            <p className="odash-hint">{pinHint}</p>

            <div className="odash-form-group">
              <label>Description</label>
              <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} required />
            </div>

            <div className="odash-form-row">
              <div className="odash-form-group">
                <label>Amenities (comma-separated)</label>
                <input value={amenitiesText} onChange={(e) => setAmenitiesText(e.target.value)} placeholder="Wi-Fi, Parking, CCTV" />
              </div>
              <div className="odash-form-group">
                <label>House rules (comma-separated)</label>
                <input value={houseRulesText} onChange={(e) => setHouseRulesText(e.target.value)} placeholder="No smoking, No pets" />
              </div>
            </div>

            <div className="odash-form-group">
              <label>Photo</label>
              <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setPhotoFile(e.target.files?.[0] ?? null)} />
              <input
                type="url"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="or paste a photo link"
              />
            </div>

            <div className="odash-form-group">
              <label>360° rooms</label>
              {panoramaDrafts.map((room, index) => (
                <div className="odash-form-row" key={index}>
                  <input
                    value={room.label}
                    placeholder="Room name"
                    maxLength={40}
                    onChange={(event) => setPanoramaDrafts((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, label: event.target.value } : item))}
                  />
                  <input
                    type="file"
                    accept="image/jpeg,image/webp"
                    onChange={(event) => {
                      const file = event.target.files?.[0] ?? null;
                      setPanoramaDrafts((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, file } : item));
                    }}
                  />
                  <button
                    type="button"
                    className="odash-room-remove"
                    onClick={() => setPanoramaDrafts((current) => current.filter((_, itemIndex) => itemIndex !== index))}
                  >
                    Remove
                  </button>
                </div>
              ))}
              {panoramaDrafts.length < 5 && (
                <button
                  type="button"
                  className="odash-new-btn"
                  onClick={() => setPanoramaDrafts((current) => [...current, { label: "", url: "", file: null }])}
                >
                  Add 360° room
                </button>
              )}
              <p className="odash-hint">JPEG or WebP, about twice as wide as it is tall, up to 15 MB. Up to 5 rooms. Updating the tour does not send an approved listing back for review. To build a room from phone photos, use Phone tour on the listing card.</p>
            </div>

            {formMessage && <p className="odash-form-message">{formMessage}</p>}

            <button type="submit" className="odash-submit-btn" disabled={submitting}>
              {submitting ? "Saving..." : editingId ? "Save listing" : "Create listing"}
            </button>
          </form>
        )}

        <section className="odash-listings-section">
          <h2>{FILTER_LABELS[listingFilter]}</h2>

          {loading ? (
            <OwnerCardSkeletons count={3} />
          ) : error ? (
            <p className="odash-form-message" role="alert">{error}</p>
          ) : listings.length === 0 ? (
            showForm ? null : (
              <OwnerEmptyState
                icon={<IconHome />}
                text="Add a room or unit with its rent, barangay and photos. An administrator reviews it before tenants can see it."
                actionLabel="Add your first listing"
                onAction={openNewListing}
              />
            )
          ) : visibleListings.length === 0 ? (
            <OwnerEmptyState
              icon={<IconClock />}
              text={`None of your listings are in "${FILTER_LABELS[listingFilter]}" right now.`}
              actionLabel="Show all listings"
              onAction={() => goToListings("all")}
            />
          ) : (
            <div className="odash-listing-grid">
              {visibleListings.map((listing) => (
                <div className="odash-listing-card" key={listing._id}>
                  <div
                    className="odash-listing-thumb"
                    style={mediaUrl(listing.imageUrl) ? { backgroundImage: `url("${mediaUrl(listing.imageUrl)}")` } : undefined}
                  >
                    {!listing.imageUrl && <span className="onx-no-photo">No photo yet</span>}
                    <span className={listing.verified ? "odash-badge verified" : listing.reviewNote ? "odash-badge rejected" : "odash-badge pending"}>
                      {listing.verified ? "Verified" : listing.reviewNote ? "Disapproved" : "Pending review"}
                    </span>
                  </div>
                  <div className="odash-listing-info">
                    <div className="odash-listing-meta">
                      <span>{listing.type} · {listing.barangay}</span>
                      <span className="odash-listing-price">₱{listing.price.toLocaleString()}/mo</span>
                    </div>
                    <h3>{listing.title}</h3>
                    <span className="odash-listing-status">
                      {listing.available ? "Available" : "Reserved"}
                    </span>
                    {listing.reviewNote && !listing.verified && (
                      <p className="odash-hint">Disapproval comment: {listing.reviewNote}</p>
                    )}
                    {listingReviews[listing._id]?.count ? (
                      <p className="odash-hint">
                        ★ {listingReviews[listing._id].average} · {listingReviews[listing._id].count} rating(s)
                      </p>
                    ) : (
                      <p className="odash-hint">No ratings yet</p>
                    )}
                    {listingReviews[listing._id]?.reviews.slice(0, 2).map((review) => (
                      <p key={`${listing._id}-${review.tenantName}-${review.comment}`} className="odash-hint">
                        {review.tenantName}: {review.rating}/5 — {review.comment}
                      </p>
                    ))}
                    <div className="odash-listing-actions">
                      <button type="button" className="odash-new-btn odash-listing-action" onClick={() => openEditor(listing)}>Edit</button>
                      <button type="button" className="odash-new-btn odash-listing-action" onClick={() => setPhoneTour({ id: listing._id, title: listing.title })}>Phone tour</button>
                      <button type="button" className="odash-new-btn odash-listing-action danger" onClick={() => promptRemoveListing(listing._id)}>Remove</button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
        {phoneTour && (
          <PhoneTour listingId={phoneTour.id} title={phoneTour.title} onClose={() => setPhoneTour(null)} />
        )}
      </>
    );
  }

  function promptReservationDecision(id: string, decision: "approve" | "reject") {
    setConfirmNote(reservationNotes[id] || "");
    setConfirmError("");
    setConfirm({
      title: decision === "approve" ? "Approve reservation" : "Disapprove reservation",
      message: decision === "approve"
        ? "The tenant can continue to payment for this listing."
        : "The tenant will be notified that the request was not approved.",
      noteRequired: decision === "reject",
      tone: decision === "reject" ? "danger" : "primary",
      confirmLabel: decision === "approve" ? "Approve" : "Disapprove",
      onConfirm: async (note) => {
        const response = await api.patch(
          `/reservations/${id}/decision`,
          { decision, responseNote: note },
          getAuthHeaders()
        );
        setReservationMessage(response.data.message);
        const refreshed = await api.get("/reservations/owner", getAuthHeaders());
        setReservations(refreshed.data.reservations ?? []);
        setConfirm(null);
      },
    });
  }

  function renderReservationsView() {
    return (
      <>
        <div className="odash-header">
          <div>
            <p className="odash-eyebrow">MANAGE</p>
            <h1>Reservations</h1>
            <p className="odash-subtext">
              Approving a request starts the down payment. The listing stays available until that payment is confirmed.
            </p>
          </div>
        </div>
        {reservationMessage && <p className="odash-form-message">{reservationMessage}</p>}
        {reservations.length === 0 ? (
          listings.length === 0 ? (
            <OwnerEmptyState
              icon={<IconCalendar />}
              text="Tenants can request a stay once you have a listing that an administrator approved."
              actionLabel="Add your first listing"
              onAction={() => { goToListings("all"); openNewListing(); }}
            />
          ) : (
            <OwnerEmptyState
              icon={<IconCalendar />}
              text="No tenant has requested a stay yet. Requests for your approved listings will appear here."
              actionLabel="View my listings"
              onAction={() => goToListings("all")}
            />
          )
        ) : (
          <div className="onx-res-list">
            {reservations.map((reservation) => (
              <article className="onx-res-card" key={reservation._id}>
                <div className="onx-res-head">
                  <h3>{reservation.unitId?.title || "Listing"}</h3>
                  <StatusBadge kind="reservation" status={reservation.queueStatus} />
                </div>
                <dl className="onx-res-facts">
                  <div>
                    <dt>Tenant</dt>
                    <dd>
                      {reservation.tenantId?.firstName} {reservation.tenantId?.lastName}
                      {reservation.tenantId?.email ? <span>{reservation.tenantId.email}</span> : null}
                    </dd>
                  </div>
                  <div>
                    <dt>Move-in</dt>
                    <dd>{new Date(reservation.intendedMoveIn).toLocaleDateString()}</dd>
                  </div>
                  <div>
                    <dt>Move-out</dt>
                    <dd>{reservation.requestedMoveOut ? new Date(reservation.requestedMoveOut).toLocaleDateString() : "Not set"}</dd>
                  </div>
                  <div>
                    <dt>Occupants</dt>
                    <dd>
                      {reservation.occupants}
                      {reservation.queuePosition ? <span>Queue #{reservation.queuePosition}</span> : null}
                    </dd>
                  </div>
                </dl>
                {reservation.notes && <p className="onx-res-note">{reservation.notes}</p>}
                {reservation.queueStatus === "queued" && (
                  <div className="onx-res-decide">
                    <textarea
                      rows={2}
                      placeholder="Comment (required if you disapprove)"
                      value={reservationNotes[reservation._id] || ""}
                      onChange={(event) =>
                        setReservationNotes((current) => ({ ...current, [reservation._id]: event.target.value }))
                      }
                    />
                    <div className="onx-res-actions">
                      <button type="button" className="odash-new-btn" onClick={() => promptReservationDecision(reservation._id, "approve")}>
                        Approve
                      </button>
                      <button type="button" className="odash-new-btn onx-danger" onClick={() => promptReservationDecision(reservation._id, "reject")}>
                        Disapprove
                      </button>
                    </div>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </>
    );
  }

  function renderAccountView() {
    return (
      <>
        <div className="odash-header">
          <div>
            <p className="odash-eyebrow">YOU</p>
            <h1>Account</h1>
            <p className="odash-subtext">Your RENTA owner profile.</p>
          </div>
        </div>

        <div className="odash-profile-card">
          <div className="odash-profile-header">
            <div className="odash-profile-avatar">{initial}</div>
            <div>
              <p className="odash-profile-name">
                {user.firstName ? `${user.firstName} ${user.lastName ?? ""}` : "Owner"}
              </p>
              <p className="odash-profile-role">Property owner / manager</p>
            </div>
          </div>

          <div className="odash-profile-row">
            <span className="odash-profile-label">Email</span>
            <span className="odash-profile-value">{user.email ?? "—"}</span>
          </div>
          <div className="odash-profile-row">
            <span className="odash-profile-label">Verification status</span>
            <span className={user.status === "active" ? "odash-status-pill active" : "odash-status-pill pending"}>
              {user.status === "active"
                ? "Verified"
                : user.status === "rejected"
                ? "Rejected"
                : user.status === "suspended"
                ? "Suspended"
                : "Pending verification"}
            </span>
          </div>
          <div className="odash-profile-row">
            <span className="odash-profile-label">Total listings</span>
            <span className="odash-profile-value">{listings.length}</span>
          </div>

          <button className="odash-profile-logout" onClick={handleLogout}>
            Log out
          </button>
        </div>

        <OwnerVerificationPanel onStatusChange={() => setUserVersion((v) => v + 1)} />
      </>
    );
  }

  function sidebarItemClass(isActive: boolean) {
    return isActive ? "odash-sidebar-item active" : "odash-sidebar-item";
  }

  return (
    <div className="odash-shell">
      <header className="odash-topbar">
        <button
          className="odash-hamburger"
          onClick={() => setSidebarExpanded((v) => !v)}
          aria-label="Toggle menu"
        >
          <IconMenu />
        </button>
        <button className="odash-logo" onClick={() => goToListings("all")}>
          <span className="odash-logo-circle">R.</span>
          <span className="odash-logo-text">RENTA</span>
        </button>
      </header>

      <div className="odash-body">
        <aside className={sidebarExpanded ? "odash-sidebar expanded" : "odash-sidebar"}>
          <div className="odash-sidebar-section">
            <button
              className={sidebarItemClass(activeView === "listings" && listingFilter === "all")}
              onClick={() => goToListings("all")}
            >
              <IconHome />
              {sidebarExpanded && <span>My listings</span>}
            </button>
          </div>

          <div className="odash-sidebar-divider" />

          <div className="odash-sidebar-section">
            {sidebarExpanded && <span className="odash-sidebar-label">Manage</span>}
            <button
              className={sidebarItemClass(activeView === "reservations")}
              onClick={() => goToView("reservations")}
            >
              <IconCalendar />
              {sidebarExpanded && <span>Reservations</span>}
            </button>
          </div>

          <div className="odash-sidebar-divider" />

          <div className="odash-sidebar-section">
            {sidebarExpanded && <span className="odash-sidebar-label">Listings</span>}
            <button
              className={sidebarItemClass(activeView === "listings" && listingFilter === "verified")}
              onClick={() => goToListings("verified")}
            >
              <IconCheckCircle />
              {sidebarExpanded && <span>Verified</span>}
            </button>
            <button
              className={sidebarItemClass(activeView === "listings" && listingFilter === "pending")}
              onClick={() => goToListings("pending")}
            >
              <IconClock />
              {sidebarExpanded && <span>Pending review</span>}
            </button>
            <button
              className={sidebarItemClass(activeView === "listings" && listingFilter === "available")}
              onClick={() => goToListings("available")}
            >
              <IconDoor />
              {sidebarExpanded && <span>Available</span>}
            </button>
            <button
              className={sidebarItemClass(activeView === "listings" && listingFilter === "occupied")}
              onClick={() => goToListings("occupied")}
            >
              <IconLock />
              {sidebarExpanded && <span>Occupied</span>}
            </button>
          </div>

          <div className="odash-sidebar-divider" />

          <div className="odash-sidebar-section">
            {sidebarExpanded && <span className="odash-sidebar-label">You</span>}
            <button
              className={sidebarItemClass(activeView === "notifications")}
              onClick={() => goToView("notifications")}
            >
              <IconBell />
              {sidebarExpanded && <span>Notifications{notifications.unread > 0 ? ` (${notifications.unread})` : ""}</span>}
            </button>
            <button className={sidebarItemClass(activeView === "ratings")} onClick={() => goToView("ratings")}><IconStar />{sidebarExpanded && <span>Ratings and reviews</span>}</button>
            <button className={sidebarItemClass(activeView === "settings")} onClick={() => goToView("settings")}><IconSettings />{sidebarExpanded && <span>Settings</span>}</button>
          </div>

          <div className="odash-sidebar-section odash-sidebar-bottom">
            <button className="odash-sidebar-item" onClick={handleLogout}>
              <IconPower />
              {sidebarExpanded && <span>Log out</span>}
            </button>
          </div>
        </aside>

        <main className="odash-main">
          <div className="odash-content">
            {activeView === "listings" && renderListingsView()}

            {activeView === "reservations" && renderReservationsView()}

            {activeView === "notifications" && (
              <>
                <div className="odash-header">
                  <div>
                    <p className="odash-eyebrow">YOU</p>
                    <h1>Notifications</h1>
                  </div>
                </div>
                <NotificationList items={notifications.items} onRead={notifications.markRead} />
              </>
            )}

            {activeView === "account" && renderAccountView()}
            {activeView === "ratings" && <OwnerRatings />}
            {activeView === "settings" && <SettingsPage role="owner" section={settingsSection} onSectionChange={setSettingsSection} onNavigate={goToView} />}
          </div>
        </main>
      </div>
      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirm?.title ?? ""}
        message={confirm?.message ?? ""}
        tone={confirm?.tone}
        confirmLabel={confirm?.confirmLabel}
        noteRequired={confirm?.noteRequired}
        note={confirmNote}
        onNoteChange={confirm?.noteRequired ? setConfirmNote : undefined}
        busy={confirmBusy}
        error={confirmError}
        onCancel={() => !confirmBusy && setConfirm(null)}
        onConfirm={() => {
          if (!confirm) return;
          setConfirmBusy(true);
          setConfirmError("");
          void confirm.onConfirm(confirmNote.trim()).catch((err: { response?: { data?: { message?: string } } }) => {
            setConfirmError(err.response?.data?.message || "That action could not be completed.");
          }).finally(() => setConfirmBusy(false));
        }}
      />
    </div>
  );
}

export default OwnerDashboard;