// A listing card that opens the listing and carries the compare toggle beside the link
// (a button may not sit inside an <a>).
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { CompareToggle } from "../../components/CompareWidgets";
import { Icon } from "../../components/shell/icons";
import { useI18n } from "../../i18n/I18nProvider";
import { mediaUrl } from "../../lib/media";
import { typeLabel, type TenantListing } from "./tenantShared";

export interface ListingCardProps {
  listing: TenantListing;
  /** Where ListingDetail's "Back" returns to. */
  from: string;
  compareSelected: boolean;
  compareDisabled: boolean;
  onToggleCompare: () => void;
  /** Extra line under the card (e.g. "Viewed 2 hours ago", distance). */
  note?: ReactNode;
}

export default function ListingCard({ listing, from, compareSelected, compareDisabled, onToggleCompare, note }: ListingCardProps) {
  const { t, formatCurrency, formatNumber } = useI18n();
  const photo = mediaUrl(listing.imageUrl);
  const [imageFailed, setImageFailed] = useState(false);

  return (
    <article className="tn-card">
      <Link to={`/listings/${listing._id}`} state={{ from }} className="tn-card__link">
        <div className="tn-card__media">
          {photo && !imageFailed ? (
            <img src={photo} alt={`${listing.title} property`} loading="lazy" onError={() => setImageFailed(true)} />
          ) : (
            <Icon name="building" size={32} className="tn-card__placeholder" />
          )}
          <div className="tn-card__tags">
            {listing.verified && (
              <span className="sw-badge sw-badge--success">
                <Icon name="shieldCheck" size={12} /> {t("tenant.card.verified")}
              </span>
            )}
            {listing.hasTour && <span className="sw-badge sw-badge--info">{t("tenant.card.tour")}</span>}
          </div>
        </div>
        <div className="tn-card__body">
          <p className="tn-card__meta">
            {[typeLabel(t, listing.type), listing.barangay].filter(Boolean).join(" · ")}
          </p>
          <h3 className="tn-card__title">{listing.title}</h3>
          <p className="tn-card__price">{t("tenant.card.pricePerMonth", { price: formatCurrency(listing.price) })}</p>
          <div className="tn-card__footer">
            <span>{t(listing.capacity === 1 ? "tenant.card.capacityOne" : "tenant.card.capacity", { count: formatNumber(listing.capacity) })}</span>
            <span title={t("tenant.card.transparencyHint")}>
              {t("tenant.card.transparency", { score: formatNumber(listing.transparency) })}
            </span>
          </div>
          {note ? <p className="tn-card__note">{note}</p> : null}
        </div>
      </Link>
      <div className="tn-card__compare">
        <CompareToggle selected={compareSelected} disabled={compareDisabled} onToggle={onToggleCompare} />
      </div>
    </article>
  );
}
