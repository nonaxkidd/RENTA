import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import ListingImage from "../components/ListingImage";
import api from "../services/api";
import "./Landing.css";
import "../components/ui/ui.css";

type Listing = {
  _id: string;
  title: string;
  type: string;
  barangay: string;
  price: number;
  imageUrl?: string;
  capacity: number;
};

function Browse() {
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [minPrice, setMinPrice] = useState(params.get("minPrice") ?? "");
  const [maxPrice, setMaxPrice] = useState(params.get("maxPrice") ?? "");
  const [sort, setSort] = useState(params.get("sort") ?? "newest");
  const [type, setType] = useState(params.get("type") ?? "");
  const [listings, setListings] = useState<Listing[]>([]);
  const [total, setTotal] = useState(0);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const min = params.get("minPrice");
    const max = params.get("maxPrice");
    if (min && max && Number(min) > Number(max)) {
      setMessage("Minimum price cannot be higher than maximum price.");
      setListings([]);
      return;
    }
    const query = new URLSearchParams({ limit: "20", page: params.get("page") || "1", sort: params.get("sort") || "newest" });
    ["q", "minPrice", "maxPrice", "type", "capacity"].forEach((key) => {
      const value = params.get(key);
      if (value) query.set(key, value);
    });
    let cancelled = false;
    api.get(`/listings?${query.toString()}`)
      .then((response) => {
        if (cancelled) return;
        setListings(response.data.listings ?? []);
        setTotal(response.data.total ?? 0);
        setMessage("");
      })
      .catch((error) => {
        if (!cancelled) setMessage(error.response?.data?.message || "Couldn't load listings.");
      });
    return () => {
      cancelled = true;
    };
  }, [params]);

  function apply(event: FormEvent) {
    event.preventDefault();
    const next = new URLSearchParams();
    if (q.trim()) next.set("q", q.trim());
    if (minPrice) next.set("minPrice", minPrice);
    if (maxPrice) next.set("maxPrice", maxPrice);
    if (sort) next.set("sort", sort);
    if (type) next.set("type", type);
    setParams(next);
  }

  return (
    <main className="landing browse-page">
      <Link to="/" className="auth-back">← Back to home</Link>
      <h1>Browse rentals</h1>
      <form onSubmit={apply} className="hero-search browse-search">
        <input value={q} onChange={(event) => setQ(event.target.value)} placeholder="Search title, barangay, description, or type" />
        <button type="submit">Search</button>
      </form>
      <div className="filter-row browse-filters">
        <input type="number" min={0} placeholder="Min price" value={minPrice} onChange={(event) => setMinPrice(event.target.value)} />
        <input type="number" min={0} placeholder="Max price" value={maxPrice} onChange={(event) => setMaxPrice(event.target.value)} />
        <select value={sort} onChange={(event) => setSort(event.target.value)}>
          <option value="newest">Newest</option>
          <option value="price_asc">Price: low to high</option>
          <option value="price_desc">Price: high to low</option>
        </select>
        <select value={type} onChange={(event) => setType(event.target.value)}>
          <option value="">All types</option>
          <option>Private room</option>
          <option>Studio unit</option>
          <option>1BR unit</option>
          <option>2BR unit</option>
          <option>Bedspace</option>
        </select>
      </div>
      {message && <p>{message}</p>}
      <p>{total} listing{total === 1 ? "" : "s"}</p>
      <div className="browse-grid">
        {listings.map((listing) => (
          <Link to={`/listings/${listing._id}`} key={listing._id} className="listing-card renta-card">
            <div className="listing-thumb browse-thumb">
              <ListingImage src={listing.imageUrl} alt={listing.title} />
            </div>
            <div className="listing-info">
              <span>{listing.type} · {listing.barangay}</span>
              <h3>{listing.title}</h3>
              <span>₱{listing.price.toLocaleString()}/mo</span>
            </div>
          </Link>
        ))}
      </div>
    </main>
  );
}

export default Browse;
