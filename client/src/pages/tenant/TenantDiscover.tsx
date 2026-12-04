// "Explore rentals": brackets (new / popular / all), server-side search and filters
// with "Load more", list and map views, compare toggles and an opt-in "Near me" sort.
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { MapContainer, Marker, TileLayer, Tooltip } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { LockToCalapan } from "../../components/BarangayPinMap";
import type { CompareItem } from "../../components/CompareWidgets";
import { Icon } from "../../components/shell/icons";
import { useI18n } from "../../i18n/I18nProvider";
import { apiErrorMessage } from "../../lib/apiError";
import { usePreferences } from "../../preferences/PreferencesProvider";
import api from "../../services/api";
import ListingCard from "./ListingCard";
import {
  CAPACITY_OPTIONS,
  COMPARE_LIMIT,
  KM_PER_MILE,
  LISTING_TYPES,
  PRICE_RANGES,
  haversineKm,
  isListingType,
  toListings,
  typeLabel,
  type TenantListing,
} from "./tenantShared";

const CALAPAN_CENTER: [number, number] = [13.4117, 121.1803];
const PAGE_SIZE = 12;
const NEAREST_PAGE_SIZE = 50;
const BRACKET_SIZE = 24;

// Marker colors come from the theme tokens through .tn-pin (tenantDashboard.css).
const pinIcon = L.divIcon({
  className: "tn-pin-wrap",
  html: '<span class="tn-pin"></span>',
  iconSize: [24, 24],
  iconAnchor: [12, 24],
  tooltipAnchor: [0, -22],
});

type SortMode = "newest" | "price" | "nearest";
type GeoStatus = "idle" | "locating" | "denied" | "unsupported" | "error";

interface Filters {
  q: string;
  barangay: string;
  type: string;
  priceId: string;
  capacityId: string;
  sort: SortMode;
}

interface ResultState {
  key: string;
  items: TenantListing[];
  total: number | null;
  page: number;
  pages: number | null;
  /** False when the server ignored a filter (older API) — then `total` is not trustworthy. */
  serverFiltered: boolean;
  error: string;
}

const EMPTY_RESULTS: ResultState = { key: "", items: [], total: null, page: 1, pages: null, serverFiltered: true, error: "" };

function matchesFilters(listing: TenantListing, filters: Filters): boolean {
  const price = PRICE_RANGES.find((range) => range.id === filters.priceId);
  const capacity = CAPACITY_OPTIONS.find((option) => option.id === filters.capacityId);
  if (filters.barangay && listing.barangay.toLowerCase() !== filters.barangay.toLowerCase()) return false;
  if (filters.type && listing.type !== filters.type) return false;
  if (price?.min !== undefined && listing.price < price.min) return false;
  if (price?.max !== undefined && listing.price > price.max) return false;
  if (capacity?.min !== undefined && listing.capacity < capacity.min) return false;
  return true;
}

function requestParams(filters: Filters, page: number): URLSearchParams {
  const params = new URLSearchParams();
  params.set("page", String(page));
  params.set("limit", String(filters.sort === "nearest" ? NEAREST_PAGE_SIZE : PAGE_SIZE));
  if (filters.q) params.set("q", filters.q);
  if (filters.barangay) params.set("barangay", filters.barangay);
  if (filters.type) params.set("type", filters.type);
  const price = PRICE_RANGES.find((range) => range.id === filters.priceId);
  if (price?.min !== undefined) params.set("minPrice", String(price.min));
  if (price?.max !== undefined) params.set("maxPrice", String(price.max));
  const capacity = CAPACITY_OPTIONS.find((option) => option.id === filters.capacityId);
  if (capacity?.min !== undefined) params.set("minCapacity", String(capacity.min));
  if (filters.sort === "price") params.set("sort", "price");
  return params;
}

function readNumber(body: unknown, field: string): number | null {
  if (typeof body !== "object" || body === null) return null;
  const value = (body as Record<string, unknown>)[field];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function readField(body: unknown, field: string): unknown {
  return typeof body === "object" && body !== null ? (body as Record<string, unknown>)[field] : undefined;
}

async function fetchResults(filters: Filters, page: number, signal?: AbortSignal) {
  const response = await api.get<unknown>(`/listings?${requestParams(filters, page).toString()}`, { signal });
  const raw = toListings(readField(response.data, "listings"));
  const items = raw.filter((listing) => matchesFilters(listing, filters));
  return {
    items,
    total: readNumber(response.data, "total"),
    pages: readNumber(response.data, "pages"),
    page: readNumber(response.data, "page") ?? page,
    serverFiltered: items.length === raw.length,
    fullPage: raw.length >= (filters.sort === "nearest" ? NEAREST_PAGE_SIZE : PAGE_SIZE),
  };
}

export interface TenantDiscoverProps {
  compareItems: CompareItem[];
  onToggleCompare(listing: TenantListing): void;
}

export default function TenantDiscover({ compareItems, onToggleCompare }: TenantDiscoverProps) {
  const { t, formatNumber, formatCurrency } = useI18n();
  const { prefs, ready: prefsReady } = usePreferences();
  const location = useLocation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const from = `/tenant${location.search}`;

  // URL-synced filters (so "Back" from a listing restores them).
  const qParam = params.get("q") ?? "";
  const barangayParam = params.get("barangay");
  const typeParam = params.get("type") ?? "";
  const priceParam = params.get("price") ?? "any";
  const capacityParam = params.get("capacity") ?? "any";
  const showAll = params.get("all") === "1";
  const mode = params.get("mode") === "map" ? "map" : "list";

  const defaultBarangay = prefsReady ? prefs.location.defaultBarangay : "";
  const barangay = barangayParam === null ? defaultBarangay : barangayParam === "all" ? "" : barangayParam;
  const type = isListingType(typeParam) ? typeParam : "";
  const priceId = PRICE_RANGES.some((range) => range.id === priceParam) ? priceParam : "any";
  const capacityId = CAPACITY_OPTIONS.some((option) => option.id === capacityParam) ? capacityParam : "any";

  const [queryInput, setQueryInput] = useState(qParam);
  const [sort, setSort] = useState<SortMode>("newest");
  const [position, setPosition] = useState<{ lat: number; lng: number } | null>(null);
  const [geoStatus, setGeoStatus] = useState<GeoStatus>("idle");
  const [barangays, setBarangays] = useState<string[]>([]);
  const [brackets, setBrackets] = useState<{ loaded: boolean; items: TenantListing[]; error: string }>({
    loaded: false,
    items: [],
    error: "",
  });
  const [results, setResults] = useState<ResultState>(EMPTY_RESULTS);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState("");
  const paramsRef = useRef(params);

  useEffect(() => {
    paramsRef.current = params;
  }, [params]);

  function updateParams(patch: Record<string, string | null>) {
    const next = new URLSearchParams(paramsRef.current);
    for (const [key, value] of Object.entries(patch)) {
      if (value === null || value === "") next.delete(key);
      else next.set(key, value);
    }
    setParams(next, { replace: true });
  }

  // Debounced search text → ?q=
  useEffect(() => {
    const value = queryInput.trim().slice(0, 80);
    if (value === (paramsRef.current.get("q") ?? "")) return undefined;
    const handle = window.setTimeout(() => {
      const next = new URLSearchParams(paramsRef.current);
      if (value) next.set("q", value);
      else next.delete("q");
      setParams(next, { replace: true });
    }, 300);
    return () => window.clearTimeout(handle);
  }, [queryInput, setParams]);

  const nearestAvailable = prefsReady && prefs.location.useDeviceLocation;
  const effectiveSort: SortMode = sort === "nearest" && (!nearestAvailable || !position) ? "newest" : sort;

  const filters = useMemo<Filters>(
    () => ({ q: qParam.trim(), barangay, type, priceId, capacityId, sort: effectiveSort }),
    [qParam, barangay, type, priceId, capacityId, effectiveSort],
  );
  const filterKey = JSON.stringify(filters);
  const resultsMode =
    showAll || Boolean(filters.q || filters.barangay || filters.type) || priceId !== "any" || capacityId !== "any" || effectiveSort !== "newest";
  const hasFilters = Boolean(filters.q || barangayParam !== null || filters.type) || priceId !== "any" || capacityId !== "any";

  // Barangay list for the select.
  useEffect(() => {
    let cancelled = false;
    api
      .get<unknown>("/listings/barangays")
      .then((response) => {
        const list = readField(response.data, "barangays");
        if (!cancelled && Array.isArray(list)) setBarangays(list.filter((item): item is string => typeof item === "string"));
      })
      .catch(() => {
        // The select still offers "All barangays" and the current value.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Brackets (shown when nothing is filtered).
  useEffect(() => {
    if (resultsMode || brackets.loaded) return undefined;
    const controller = new AbortController();
    api
      .get<unknown>(`/listings?limit=${BRACKET_SIZE}`, { signal: controller.signal })
      .then((response) => setBrackets({ loaded: true, items: toListings(readField(response.data, "listings")), error: "" }))
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setBrackets({ loaded: true, items: [], error: apiErrorMessage(err, t("tenant.discover.loadError")) });
      });
    return () => controller.abort();
  }, [resultsMode, brackets.loaded, t]);

  // First page of results whenever the filters change.
  useEffect(() => {
    if (!resultsMode || !prefsReady) return undefined;
    const controller = new AbortController();
    fetchResults(filters, 1, controller.signal)
      .then((result) =>
        setResults({
          key: filterKey,
          items: result.items,
          total: result.total,
          page: result.page,
          pages: result.pages ?? (result.fullPage ? null : result.page),
          serverFiltered: result.serverFiltered,
          error: "",
        }),
      )
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setResults({ ...EMPTY_RESULTS, key: filterKey, error: apiErrorMessage(err, t("tenant.discover.loadError")) });
        }
      });
    return () => controller.abort();
  }, [filters, filterKey, resultsMode, prefsReady, t]);

  const resultsLoading = resultsMode && results.key !== filterKey;
  const canLoadMore = !resultsLoading && !results.error && (results.pages === null || results.page < results.pages);

  async function loadMore() {
    setLoadingMore(true);
    setMoreError("");
    try {
      const result = await fetchResults(filters, results.page + 1);
      setResults((current) => {
        if (current.key !== filterKey) return current;
        const seen = new Set(current.items.map((item) => item._id));
        return {
          ...current,
          items: [...current.items, ...result.items.filter((item) => !seen.has(item._id))],
          page: result.page,
          pages: result.pages ?? (result.fullPage ? null : result.page),
          total: result.total ?? current.total,
          serverFiltered: current.serverFiltered && result.serverFiltered,
        };
      });
    } catch (err: unknown) {
      setMoreError(apiErrorMessage(err, t("tenant.discover.loadError")));
    } finally {
      setLoadingMore(false);
    }
  }

  const distances = useMemo(() => {
    const map = new Map<string, number>();
    if (!position) return map;
    for (const listing of results.items) {
      if (listing.lat !== undefined && listing.lng !== undefined) {
        map.set(listing._id, haversineKm(position, { lat: listing.lat, lng: listing.lng }));
      }
    }
    return map;
  }, [position, results.items]);

  const shownResults = useMemo(() => {
    if (effectiveSort !== "nearest") return results.items;
    return [...results.items].sort(
      (a, b) => (distances.get(a._id) ?? Number.POSITIVE_INFINITY) - (distances.get(b._id) ?? Number.POSITIVE_INFINITY),
    );
  }, [results.items, distances, effectiveSort]);

  function distanceLabel(listingId: string): string | undefined {
    if (!nearestAvailable) return undefined;
    const km = distances.get(listingId);
    if (km === undefined) return undefined;
    const miles = prefs.location.distanceUnit === "mi";
    const value = formatNumber(miles ? km / KM_PER_MILE : km, { maximumFractionDigits: 1 });
    return t(miles ? "tenant.discover.distanceMi" : "tenant.discover.distanceKm", { distance: value });
  }

  function requestNearest() {
    if (typeof navigator === "undefined" || !("geolocation" in navigator)) {
      setGeoStatus("unsupported");
      return;
    }
    setGeoStatus("locating");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPosition({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setGeoStatus("idle");
        setSort("nearest");
      },
      (error) => {
        setGeoStatus(error.code === error.PERMISSION_DENIED ? "denied" : "error");
        setSort((current) => (current === "nearest" ? "newest" : current));
      },
      { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 },
    );
  }

  function changeSort(next: SortMode) {
    if (next === "nearest") {
      requestNearest();
      return;
    }
    setGeoStatus("idle");
    setSort(next);
  }

  function changeBarangay(value: string) {
    updateParams({ barangay: value === "" ? (defaultBarangay ? "all" : null) : value });
  }

  function clearFilters() {
    setQueryInput("");
    setSort("newest");
    setGeoStatus("idle");
    updateParams({ q: null, barangay: defaultBarangay ? "all" : null, type: null, price: null, capacity: null, all: null });
  }

  function handleSearchSubmit(event: FormEvent) {
    event.preventDefault();
    const value = queryInput.trim().slice(0, 80);
    updateParams({ q: value || null, all: value ? null : "1" });
  }

  const barangayOptions = useMemo(() => {
    const list = [...barangays];
    if (barangay && !list.some((name) => name.toLowerCase() === barangay.toLowerCase())) list.unshift(barangay);
    return list;
  }, [barangays, barangay]);

  function priceLabel(id: string): string {
    switch (id) {
      case "under5k":
        return t("tenant.discover.priceUnder", { amount: formatCurrency(5000) });
      case "5kto8k":
        return t("tenant.discover.priceBetween", { min: formatCurrency(5000), max: formatCurrency(8000) });
      case "over8k":
        return t("tenant.discover.priceOver", { amount: formatCurrency(8000) });
      default:
        return t("tenant.discover.anyPrice");
    }
  }

  function capacityLabel(id: string): string {
    return id === "any" ? t("tenant.discover.anyCapacity") : t("tenant.discover.capacityAtLeast", { count: formatNumber(Number(id)) });
  }

  function isSelected(id: string) {
    return compareItems.some((item) => item.id === id);
  }

  function renderCard(listing: TenantListing) {
    const selected = isSelected(listing._id);
    const distance = distanceLabel(listing._id);
    return (
      <ListingCard
        key={listing._id}
        listing={listing}
        from={from}
        compareSelected={selected}
        compareDisabled={!selected && compareItems.length >= COMPARE_LIMIT}
        onToggleCompare={() => onToggleCompare(listing)}
        note={distance ? (
          <>
            <Icon name="mapPin" size={14} /> {distance}
          </>
        ) : undefined}
      />
    );
  }

  function renderSkeleton(count: number) {
    return (
      <div className="tn-grid" aria-hidden="true">
        {Array.from({ length: count }, (_, index) => (
          <div className="tn-card tn-card--skeleton" key={index}>
            <div className="sw-skeleton tn-skeleton-media" />
            <div className="tn-card__body">
              <div className="sw-skeleton tn-skeleton-line" />
              <div className="sw-skeleton tn-skeleton-line tn-skeleton-line--short" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  const geoMessage =
    geoStatus === "locating"
      ? t("tenant.discover.locating")
      : geoStatus === "denied"
        ? t("tenant.discover.locationDenied")
        : geoStatus === "unsupported"
          ? t("tenant.discover.locationUnsupported")
          : geoStatus === "error"
            ? t("tenant.discover.locationError")
            : "";

  const newest = brackets.items.slice(0, 4);
  const popular = [...brackets.items].sort((a, b) => b.transparency - a.transparency).slice(0, 4);
  const general = brackets.items.slice(0, 8);

  function renderBracket(title: string, subtitle: string, items: TenantListing[]) {
    return (
      <section className="tn-section" aria-label={title}>
        <div className="tn-section__head">
          <h2 className="sw-section-title">{title}</h2>
          <span className="tn-section__sub">{subtitle}</span>
        </div>
        {!brackets.loaded ? (
          renderSkeleton(3)
        ) : items.length === 0 ? (
          <p className="tn-muted">{brackets.error || t("tenant.discover.noListingsYet")}</p>
        ) : (
          <div className="tn-grid">{items.map(renderCard)}</div>
        )}
      </section>
    );
  }

  const countText = resultsLoading
    ? t("tenant.discover.searching")
    : results.total !== null && results.serverFiltered && results.total >= shownResults.length
      ? t("tenant.discover.showingOf", { shown: formatNumber(shownResults.length), total: formatNumber(results.total) })
      : t(shownResults.length === 1 ? "tenant.discover.matchOne" : "tenant.discover.matches", { count: formatNumber(shownResults.length) });

  return (
    <div className="tn-discover">
      <header className="sw-page-header">
        <p className="sw-page-header__eyebrow">{t("tenant.discover.eyebrow")}</p>
        <h1 className="sw-page-header__title" tabIndex={-1}>
          {t("tenant.discover.title")}
        </h1>
        <p className="sw-page-header__subtitle">{t("tenant.discover.subtitle")}</p>
      </header>

      <div className="tn-search sw-card">
        <form className="tn-search__form" role="search" onSubmit={handleSearchSubmit}>
          <label htmlFor="tn-search-input" className="sw-visually-hidden">
            {t("tenant.discover.searchLabel")}
          </label>
          <span className="tn-search__icon" aria-hidden="true">
            <Icon name="search" size={18} />
          </span>
          <input
            id="tn-search-input"
            className="sw-input tn-search__input"
            type="search"
            placeholder={t("tenant.discover.searchPlaceholder")}
            value={queryInput}
            maxLength={80}
            onChange={(event) => setQueryInput(event.target.value)}
          />
          <button type="submit" className="sw-btn sw-btn--primary">
            {t("tenant.discover.searchButton")}
          </button>
        </form>

        <div className="tn-filters">
          <label className="tn-filter">
            <span className="tn-filter__label">{t("tenant.discover.barangay")}</span>
            <select className="sw-select" value={barangay} onChange={(event) => changeBarangay(event.target.value)}>
              <option value="">{t("tenant.discover.allBarangays")}</option>
              {barangayOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="tn-filter">
            <span className="tn-filter__label">{t("tenant.discover.type")}</span>
            <select className="sw-select" value={type} onChange={(event) => updateParams({ type: event.target.value || null })}>
              <option value="">{t("tenant.discover.allTypes")}</option>
              {LISTING_TYPES.map((value) => (
                <option key={value} value={value}>
                  {typeLabel(t, value)}
                </option>
              ))}
            </select>
          </label>
          <label className="tn-filter">
            <span className="tn-filter__label">{t("tenant.discover.price")}</span>
            <select
              className="sw-select"
              value={priceId}
              onChange={(event) => updateParams({ price: event.target.value === "any" ? null : event.target.value })}
            >
              {PRICE_RANGES.map((range) => (
                <option key={range.id} value={range.id}>
                  {priceLabel(range.id)}
                </option>
              ))}
            </select>
          </label>
          <label className="tn-filter">
            <span className="tn-filter__label">{t("tenant.discover.capacity")}</span>
            <select
              className="sw-select"
              value={capacityId}
              onChange={(event) => updateParams({ capacity: event.target.value === "any" ? null : event.target.value })}
            >
              {CAPACITY_OPTIONS.map((option) => (
                <option key={option.id} value={option.id}>
                  {capacityLabel(option.id)}
                </option>
              ))}
            </select>
          </label>
          <label className="tn-filter">
            <span className="tn-filter__label">{t("tenant.discover.sort")}</span>
            <select
              className="sw-select"
              value={geoStatus === "locating" ? "nearest" : effectiveSort}
              onChange={(event) => changeSort(event.target.value as SortMode)}
            >
              <option value="newest">{t("tenant.discover.sortNewest")}</option>
              <option value="price">{t("tenant.discover.sortPrice")}</option>
              {nearestAvailable && <option value="nearest">{t("tenant.discover.sortNearest")}</option>}
            </select>
          </label>
          {(hasFilters || effectiveSort !== "newest" || showAll) && (
            <button type="button" className="sw-btn sw-btn--ghost tn-filters__clear" onClick={clearFilters}>
              {t("common.clearFilters")}
            </button>
          )}
        </div>
        <p className="tn-geo-status" role="status" aria-live="polite">
          {geoMessage}
        </p>
      </div>

      {resultsMode ? (
        <section className="tn-section" aria-labelledby="tn-results-heading">
          <div className="tn-results-head">
            <h2 id="tn-results-heading" className="sw-section-title" aria-live="polite">
              {countText}
            </h2>
            <div className="sw-tabs tn-mode-toggle" role="group" aria-label={t("tenant.discover.viewMode")}>
              <button
                type="button"
                className="sw-tab"
                aria-pressed={mode === "list"}
                onClick={() => updateParams({ mode: null })}
              >
                <Icon name="grid" size={16} /> {t("tenant.discover.listView")}
              </button>
              <button
                type="button"
                className="sw-tab"
                aria-pressed={mode === "map"}
                onClick={() => updateParams({ mode: "map" })}
              >
                <Icon name="mapPin" size={16} /> {t("tenant.discover.mapView")}
              </button>
            </div>
          </div>

          {resultsLoading ? (
            renderSkeleton(6)
          ) : results.error ? (
            <div className="sw-empty" role="alert">
              <p className="sw-empty__title">{results.error}</p>
            </div>
          ) : shownResults.length === 0 ? (
            <div className="sw-empty">
              <p className="sw-empty__title">{t("tenant.discover.noMatches")}</p>
              <p className="sw-empty__text">{t("tenant.discover.noMatchesHint")}</p>
              {(hasFilters || effectiveSort !== "newest") && (
                <button type="button" className="sw-btn sw-btn--secondary" onClick={clearFilters}>
                  {t("common.clearFilters")}
                </button>
              )}
            </div>
          ) : mode === "list" ? (
            <div className="tn-grid">{shownResults.map(renderCard)}</div>
          ) : (
            <div className="tn-map-split">
              <ul className="tn-map-list" aria-label={t("tenant.discover.mapListLabel")}>
                {shownResults.map((listing) => {
                  const distance = distanceLabel(listing._id);
                  return (
                    <li key={listing._id}>
                      <Link to={`/listings/${listing._id}`} state={{ from }} className="tn-map-card">
                        <span className="tn-map-card__title">{listing.title}</span>
                        <span className="tn-map-card__meta">
                          {[typeLabel(t, listing.type), listing.barangay, distance].filter(Boolean).join(" · ")}
                        </span>
                        <span className="tn-map-card__price">
                          {t("tenant.card.pricePerMonth", { price: formatCurrency(listing.price) })}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
              <div className="tn-map">
                <span className="tn-map__badge">{t("tenant.discover.mapBadge")}</span>
                <MapContainer center={CALAPAN_CENTER} zoom={14} minZoom={13} maxZoom={18} scrollWheelZoom className="tn-map__canvas">
                  <TileLayer
                    attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                    url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                  />
                  <LockToCalapan />
                  {shownResults
                    .filter((listing) => listing.lat !== undefined && listing.lng !== undefined)
                    .map((listing) => (
                      <Marker
                        key={listing._id}
                        position={[listing.lat ?? CALAPAN_CENTER[0], listing.lng ?? CALAPAN_CENTER[1]]}
                        icon={pinIcon}
                        title={listing.title}
                        alt={listing.title}
                        eventHandlers={{ click: () => navigate(`/listings/${listing._id}`, { state: { from } }) }}
                      >
                        <Tooltip direction="top" opacity={1} className="tn-map-tooltip">
                          <strong>{listing.title}</strong>
                          <br />
                          {[typeLabel(t, listing.type), listing.barangay].filter(Boolean).join(" · ")}
                          <br />
                          {t("tenant.card.pricePerMonth", { price: formatCurrency(listing.price) })}
                        </Tooltip>
                      </Marker>
                    ))}
                </MapContainer>
              </div>
            </div>
          )}

          {!resultsLoading && !results.error && shownResults.length > 0 && (
            <div className="tn-load-more">
              {canLoadMore && (
                <button type="button" className="sw-btn sw-btn--secondary" onClick={() => void loadMore()} disabled={loadingMore}>
                  {loadingMore ? t("common.loading") : t("common.loadMore")}
                </button>
              )}
              <p className="tn-muted" role="status" aria-live="polite">
                {moreError}
              </p>
            </div>
          )}
        </section>
      ) : (
        <>
          {renderBracket(t("tenant.discover.newTitle"), t("tenant.discover.newSubtitle"), newest)}
          {renderBracket(t("tenant.discover.popularTitle"), t("tenant.discover.popularSubtitle"), popular)}
          {renderBracket(t("tenant.discover.allTitle"), t("tenant.discover.allSubtitle"), general)}
          {brackets.loaded && brackets.items.length > 0 && (
            <div className="tn-load-more">
              <button type="button" className="sw-btn sw-btn--secondary" onClick={() => updateParams({ all: "1" })}>
                {t("tenant.discover.browseAll")}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
