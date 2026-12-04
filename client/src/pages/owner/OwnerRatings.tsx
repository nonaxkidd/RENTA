import { useEffect, useState } from "react";
import api from "../../services/api";
import { useI18n } from "../../i18n/I18nProvider";
import { apiErrorMessage } from "../../lib/apiError";

type ListingRating = {
  listingId: string;
  title: string;
  count: number;
  average: number;
  reviews: { id: string; tenantName: string; rating: number; comment: string; createdAt: string }[];
};

export default function OwnerRatings() {
  const { formatDate } = useI18n();
  const [listings, setListings] = useState<ListingRating[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    api.get("/reviews/mine").then(({ data }) => {
      if (active) setListings(Array.isArray(data?.listings) ? data.listings : []);
    }).catch((err) => { if (active) setError(apiErrorMessage(err, "Could not load listing ratings.")); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  return <section className="oratings-page">
    <header className="sw-page-header"><div><p className="sw-page-header__eyebrow">OWNER / INSIGHTS</p><h1 className="sw-page-header__title">Ratings and reviews</h1><p className="sw-page-header__subtitle">See the feedback tenants have left for each of your rental listings.</p></div></header>
    {loading ? <p className="sw-muted">Loading ratings…</p> : null}
    {error ? <p className="rset-error" role="alert">{error}</p> : null}
    {!loading && !error && listings.length === 0 ? <div className="sw-empty"><p className="sw-empty__title">No listing ratings yet</p><p className="sw-empty__text">Ratings will appear here after tenants submit eligible reviews.</p></div> : null}
    <div className="oratings-list">{listings.map((listing) => <article className="oratings-card" key={listing.listingId}>
      <div className="oratings-head"><div><h2>{listing.title}</h2><p>{listing.count} {listing.count === 1 ? "rating" : "ratings"}</p></div><div className="oratings-score"><strong>{listing.count ? listing.average.toFixed(1) : "—"}</strong><span aria-label={`${listing.average} out of 5 stars`}>★ ★ ★ ★ ★</span></div></div>
      {listing.reviews.length ? <div className="oratings-reviews">{listing.reviews.map((review) => <div className="oratings-review" key={review.id}><div className="oratings-review-top"><strong>{review.tenantName}</strong><span>{review.rating}/5 · {formatDate(review.createdAt)}</span></div><p>{review.comment}</p></div>)}</div> : <p className="sw-muted">No written reviews for this listing yet.</p>}
    </article>)}</div>
  </section>;
}
