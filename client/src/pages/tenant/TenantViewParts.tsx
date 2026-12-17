// Presentational pieces for the /tenant views. Data still comes from TenantDashboard's existing calls.
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { CompareToggle } from "../../components/CompareWidgets";
import ListingImage from "../../components/ListingImage";
import { peso } from "../../utils/money";
import "./tenantViews.css";

export interface TenantCardListing {
  _id: string;
  title: string;
  type: string;
  barangay: string;
  price: number;
  verified: boolean;
  capacity: number;
  imageUrl?: string;
}

/** Same card as the landing page: 16:10 photo, price first, then barangay · type. */
export function TenantListingCard({
  listing,
  note,
  compareSelected,
  compareDisabled,
  onToggleCompare,
}: {
  listing: TenantCardListing;
  note?: ReactNode;
  compareSelected: boolean;
  compareDisabled: boolean;
  onToggleCompare: () => void;
}) {
  return (
    <article className="tnv-card">
      <Link to={`/listings/${listing._id}`} state={{ from: "/tenant" }} className="tnv-card-link">
        <div className="tnv-card-photo">
          <ListingImage src={listing.imageUrl} alt={listing.title} />
          {listing.verified && <span className="tnv-card-verified">Verified owner</span>}
        </div>
        <div className="tnv-card-body">
          <p className="tnv-card-price">
            {peso(listing.price)}
            <span>/mo</span>
          </p>
          <p className="tnv-card-meta">{listing.barangay} · {listing.type}</p>
          <h3 className="tnv-card-title">{listing.title}</h3>
          <p className="tnv-card-foot">Up to {listing.capacity} {listing.capacity === 1 ? "person" : "people"}</p>
          {note && <p className="tnv-card-note">{note}</p>}
        </div>
      </Link>
      <div className="tnv-card-compare">
        <CompareToggle selected={compareSelected} disabled={compareDisabled} onToggle={onToggleCompare} />
      </div>
    </article>
  );
}

export function TenantCardGrid({ children }: { children: ReactNode }) {
  return <div className="tnv-grid">{children}</div>;
}

export function TenantCardSkeletons({ count = 3 }: { count?: number }) {
  return (
    <div className="tnv-grid" aria-busy="true" aria-label="Loading listings">
      {Array.from({ length: count }, (_, index) => (
        <div className="tnv-skeleton" key={index}>
          <div className="tnv-skeleton-photo" />
          <div className="tnv-skeleton-line wide" />
          <div className="tnv-skeleton-line" />
          <div className="tnv-skeleton-line narrow" />
        </div>
      ))}
    </div>
  );
}

export function TenantEmptyState({
  icon,
  text,
  actionLabel,
  onAction,
}: {
  icon: ReactNode;
  text: string;
  actionLabel: string;
  onAction: () => void;
}) {
  return (
    <div className="tnv-empty">
      <div className="tnv-empty-icon" aria-hidden="true">{icon}</div>
      <p>{text}</p>
      <button type="button" className="tnv-button" onClick={onAction}>{actionLabel}</button>
    </div>
  );
}

export interface SummaryItem {
  key: string;
  label: string;
  value: string;
  detail?: string;
  onOpen: () => void;
}

/** Only items with real, non-zero values are passed in; renders nothing when none remain. */
export function TenantSummaryStrip({ items }: { items: SummaryItem[] }) {
  if (items.length === 0) return null;
  return (
    <section className="tnv-summary" aria-label="Your activity">
      {items.map((item) => (
        <button type="button" key={item.key} className="tnv-summary-item" onClick={item.onOpen}>
          <span className="tnv-summary-label">{item.label}</span>
          <strong>{item.value}</strong>
          {item.detail && <span className="tnv-summary-detail">{item.detail}</span>}
        </button>
      ))}
    </section>
  );
}
