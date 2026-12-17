import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { MapContainer, Marker, TileLayer } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import ListingImage from "../components/ListingImage";
import { LockToCalapan } from "../components/BarangayPinMap";
import api from "../services/api";
import "./Landing.css";

interface ApiListing {
  _id: string;
  title: string;
  type: string;
  barangay: string;
  price: number;
  verified: boolean;
  imageUrl?: string;
  lat: number;
  lng: number;
  updatedAt: string;
}

const CALAPAN_CENTER: [number, number] = [13.4117, 121.1803];
const TYPE_OPTIONS = ["Private room", "Studio unit", "1BR unit", "2BR unit", "Bedspace"];

function formatRelativeTime(dateString: string) {
  const diffMs = Date.now() - new Date(dateString).getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  if (diffDays <= 0) return "Updated today";
  if (diffDays === 1) return "Updated yesterday";
  return `Updated ${diffDays} days ago`;
}

function createPriceIcon(priceLabel: string) {
  return L.divIcon({
    className: "price-marker-wrapper",
    html: `<div class="price-pin verified">${priceLabel}</div>`,
    iconSize: [70, 30],
    iconAnchor: [35, 15],
  });
}

function Landing() {
  const navigate = useNavigate();
  const [listings, setListings] = useState<ApiListing[]>([]);
  const [barangays, setBarangays] = useState<string[]>([]);
  const [searchText, setSearchText] = useState("");
  const [barangay, setBarangay] = useState("");
  const [type, setType] = useState("");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [sort, setSort] = useState("newest");
  const [applied, setApplied] = useState({ q: "", barangay: "", type: "", minPrice: "", maxPrice: "", sort: "newest" });
  const [loading, setLoading] = useState(true);
  const [listingsError, setListingsError] = useState("");
  const [filterError, setFilterError] = useState("");
  const [mapLoading, setMapLoading] = useState(true);

  const filtersActive = Boolean(
    applied.q || applied.barangay || applied.type || applied.minPrice || applied.maxPrice || applied.sort !== "newest"
  );

  useEffect(() => {
    let cancelled = false;
    api.get("/listings/barangays")
      .then((response) => {
        if (!cancelled && Array.isArray(response.data.barangays)) {
          setBarangays(response.data.barangays);
        }
      })
      .catch(() => {
        /* Select still works with an empty list; listing cards carry barangay names. */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const min = applied.minPrice === "" ? null : Number(applied.minPrice);
    const max = applied.maxPrice === "" ? null : Number(applied.maxPrice);
    if ((min != null && !Number.isFinite(min)) || (max != null && !Number.isFinite(max)) || (min != null && min < 0) || (max != null && max < 0)) {
      setFilterError("Enter a valid price range.");
      setListings([]);
      setLoading(false);
      return;
    }
    if (min != null && max != null && min > max) {
      setFilterError("Minimum price cannot be higher than maximum price.");
      setListings([]);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setListingsError("");
    setFilterError("");

    const query = new URLSearchParams({ limit: "50", page: "1", sort: applied.sort });
    if (applied.q) query.set("q", applied.q);
    if (applied.barangay) query.set("barangay", applied.barangay);
    if (applied.type) query.set("type", applied.type);
    if (applied.minPrice) query.set("minPrice", applied.minPrice);
    if (applied.maxPrice) query.set("maxPrice", applied.maxPrice);

    api.get(`/listings?${query.toString()}`)
      .then((response) => {
        if (cancelled) return;
        const rows = Array.isArray(response.data.listings) ? (response.data.listings as ApiListing[]) : [];
        setListings(rows);
      })
      .catch(() => {
        if (!cancelled) {
          setListings([]);
          setListingsError("Couldn't load listings right now.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [applied]);

  function applyFilters(next?: Partial<typeof applied>) {
    const merged = {
      q: searchText.trim(),
      barangay,
      type,
      minPrice,
      maxPrice,
      sort,
      ...next,
    };
    if (next?.q !== undefined) setSearchText(next.q);
    if (next?.barangay !== undefined) setBarangay(next.barangay);
    if (next?.type !== undefined) setType(next.type);
    if (next?.minPrice !== undefined) setMinPrice(next.minPrice);
    if (next?.maxPrice !== undefined) setMaxPrice(next.maxPrice);
    if (next?.sort !== undefined) setSort(next.sort);
    setApplied(merged);
    document.getElementById("listings")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function handleSearch(event: FormEvent) {
    event.preventDefault();
    applyFilters();
  }

  function clearFilters() {
    setSearchText("");
    setBarangay("");
    setType("");
    setMinPrice("");
    setMaxPrice("");
    setSort("newest");
    setApplied({ q: "", barangay: "", type: "", minPrice: "", maxPrice: "", sort: "newest" });
  }

  const barangaysMappedCount = new Set(listings.map((listing) => listing.barangay)).size;
  const chipBarangays = useMemo(() => {
    const names = new Set(listings.map((listing) => listing.barangay));
    return [...names].sort((a, b) => a.localeCompare(b));
  }, [listings]);

  return (
    <div className="landing-page">
      <nav className="landing-nav">
        <div className="nav-logo">
          <span className="logo-circle">R.</span>
          <span className="logo-name">RENTA</span>
          <span className="logo-tag">CALAPAN CITY</span>
        </div>
        <div className="nav-links">
          <a href="#how-it-works">How it works</a>
          <a href="#listings">Discover</a>
          <a href="#for-owners">For owners</a>
          <Link to="/register">Register</Link>
          <Link to="/login" className="nav-signin">Sign in</Link>
        </div>
      </nav>

      <div className="landing-wrap">
        <section className="hero">
          <div className="hero-text">
            <span className="hero-eyebrow">Long-term rentals in Calapan City</span>
            <h1>
              Find your next place.
              <br />
              <span className="italic-accent">Know it</span> before you go.
            </h1>
            <p className="hero-description">
              Verified rooms and units with clear monthly rent, barangay, and photos — including indoor 360° views when the owner has published them.
            </p>

            <form className="hero-search" onSubmit={handleSearch}>
              <input
                type="text"
                placeholder="Search title, barangay, or type"
                value={searchText}
                onChange={(event) => setSearchText(event.target.value)}
                aria-label="Search listings"
              />
              <button type="submit">
                Search listings <span className="button-arrow">↗</span>
              </button>
            </form>

            <div className="hero-filters" id="discover-filters">
              <label>
                <span>Barangay</span>
                <select value={barangay} onChange={(event) => setBarangay(event.target.value)}>
                  <option value="">All barangays</option>
                  {barangays.map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
              </label>
              <label>
                <span>Type</span>
                <select value={type} onChange={(event) => setType(event.target.value)}>
                  <option value="">All types</option>
                  {TYPE_OPTIONS.map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </select>
              </label>
              <label>
                <span>Min ₱</span>
                <input type="number" min={0} inputMode="numeric" placeholder="0" value={minPrice} onChange={(event) => setMinPrice(event.target.value)} />
              </label>
              <label>
                <span>Max ₱</span>
                <input type="number" min={0} inputMode="numeric" placeholder="Any" value={maxPrice} onChange={(event) => setMaxPrice(event.target.value)} />
              </label>
              <label>
                <span>Sort</span>
                <select value={sort} onChange={(event) => setSort(event.target.value)}>
                  <option value="newest">Newest</option>
                  <option value="price_asc">Price: low to high</option>
                  <option value="price_desc">Price: high to low</option>
                </select>
              </label>
              <button type="button" className="filter-apply" onClick={() => applyFilters()}>Apply filters</button>
            </div>

            {(listings.length > 0 || barangaysMappedCount > 0) && (
              <div className="hero-stats">
                {listings.length > 0 && <div><strong>{listings.length}</strong> Active listings</div>}
                {barangaysMappedCount > 0 && <div><strong>{barangaysMappedCount}</strong> Barangays mapped</div>}
              </div>
            )}
          </div>

          <div className="hero-map">
            {mapLoading && (
              <div className="map-loading-overlay">
                <div className="map-spinner" />
              </div>
            )}
            <MapContainer
              center={CALAPAN_CENTER}
              zoom={14}
              minZoom={13}
              maxZoom={18}
              scrollWheelZoom={true}
              style={{ height: "100%", width: "100%" }}
            >
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                eventHandlers={{ load: () => setMapLoading(false) }}
              />
              <LockToCalapan />
              {listings.map((listing) => (
                <Marker
                  key={listing._id}
                  position={[listing.lat, listing.lng]}
                  icon={createPriceIcon(`₱${listing.price.toLocaleString()}`)}
                  eventHandlers={{ click: () => navigate(`/listings/${listing._id}`) }}
                />
              ))}
            </MapContainer>
          </div>
        </section>

        <section className="browse-chips" aria-label="Browse by type or barangay">
          <div>
            <span className="section-eyebrow">Browse</span>
            <h2>By type or barangay</h2>
          </div>
          <div className="chip-row">
            <button type="button" className={!applied.type ? "chip active" : "chip"} onClick={() => applyFilters({ type: "" })}>All types</button>
            {TYPE_OPTIONS.map((name) => (
              <button
                type="button"
                key={name}
                className={applied.type === name ? "chip active" : "chip"}
                onClick={() => applyFilters({ type: name })}
              >
                {name}
              </button>
            ))}
          </div>
          {chipBarangays.length > 0 && (
            <div className="chip-row">
              <button type="button" className={!applied.barangay ? "chip active" : "chip"} onClick={() => applyFilters({ barangay: "" })}>All barangays</button>
              {chipBarangays.map((name) => (
                <button
                  type="button"
                  key={name}
                  className={applied.barangay === name ? "chip active" : "chip"}
                  onClick={() => applyFilters({ barangay: name })}
                >
                  {name}
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="listings-section" id="listings">
          <div className="listings-heading">
            <div>
              <span className="section-eyebrow">{filtersActive ? "Matching listings" : "Freshly reviewed"}</span>
              <h2>{filtersActive ? "Results on RENTA." : "Places with the details in view."}</h2>
            </div>
            {filtersActive && (
              <button type="button" className="clear-filters" onClick={clearFilters}>Clear filters</button>
            )}
          </div>

          {filterError && <p className="listings-message" role="alert">{filterError}</p>}

          {loading ? (
            <div className="listings-grid">
              {[1, 2, 3].map((item) => (
                <div className="skeleton-card" key={item}>
                  <div className="skeleton-thumb" />
                  <div className="skeleton-line skeleton-line-wide" />
                  <div className="skeleton-line skeleton-line-narrow" />
                </div>
              ))}
            </div>
          ) : listings.length === 0 ? (
            <div className="carousel-empty">
              <div className="empty-icon" aria-hidden="true" />
              <p>{listingsError || (filtersActive ? "No listings match those filters." : "No listings yet — check back soon.")}</p>
              {filtersActive ? (
                <button type="button" className="empty-action" onClick={clearFilters}>Clear filters</button>
              ) : (
                <Link to="/register" className="empty-action">Create an account</Link>
              )}
            </div>
          ) : (
            <div className="listings-grid">
              {listings.map((listing) => (
                <Link to={`/listings/${listing._id}`} className="listing-card" key={listing._id}>
                  <div className="listing-thumb">
                    <ListingImage className="listing-thumb-image" src={listing.imageUrl} alt={listing.title} />
                  </div>
                  <div className="listing-info">
                    <div className="listing-meta">
                      <span>{listing.type} · {listing.barangay}</span>
                      <span className="listing-price">₱{listing.price.toLocaleString()}/mo</span>
                    </div>
                    <h3>{listing.title}</h3>
                    <div className="listing-footer">
                      <span>{listing.verified ? "Verified owner" : "Owner"} · {formatRelativeTime(listing.updatedAt)}</span>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="how-it-works" id="how-it-works">
          <div className="listings-heading">
            <div>
              <span className="section-eyebrow">How it works</span>
              <h2>A clear path for tenants and owners.</h2>
            </div>
          </div>
          <div className="how-grid">
            <article className="how-card">
              <h3>For tenants</h3>
              <ol>
                <li>Search verified listings by barangay, type, and monthly rent.</li>
                <li>Open a listing, review photos, and request a stay with your move-in date.</li>
                <li>If the owner accepts, pay one month of rent as the down payment to confirm.</li>
              </ol>
            </article>
            <article className="how-card">
              <h3>For owners</h3>
              <ol>
                <li>Register, then submit ID and proof you manage the property.</li>
                <li>After approval, list a unit with a Calapan pin, photos, and optional 360° rooms.</li>
                <li>Accept or decline requests. Confirmed stays start when the tenant’s down payment clears.</li>
              </ol>
            </article>
          </div>
        </section>

        <section className="owner-cta" id="for-owners">
          <div>
            <span className="section-eyebrow light">For property owners & managers</span>
            <h2>Your rentals deserve more than a disappearing post.</h2>
            <p>
              Organize your units, answer fewer repeated questions, and share a clear, trusted view of every accommodation.
            </p>
          </div>
          <Link to="/register" className="cta-button">
            List your accommodation <span className="button-arrow">→</span>
          </Link>
        </section>
      </div>

      <footer className="landing-footer">
        <div className="footer-brand">
          <span className="footer-logo">RENTA</span>
          <span>Long-term rentals in Calapan City, Oriental Mindoro.</span>
        </div>
        <div className="footer-links">
          <a href="#listings">Discover</a>
          <a href="#how-it-works">How it works</a>
          <a href="#for-owners">For owners</a>
          <Link to="/login">Sign in</Link>
          <Link to="/register">Register</Link>
        </div>
        <span>© {new Date().getFullYear()}</span>
      </footer>
    </div>
  );
}

export default Landing;
