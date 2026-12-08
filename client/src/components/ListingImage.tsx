import { useState } from "react";
import "./ListingImage.css";

function ListingImage({ src, alt, className = "" }: { src?: string | null; alt: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) {
    return <div className={`listing-image-fallback ${className}`.trim()} role="img" aria-label="No photo">Photo unavailable</div>;
  }
  return <img className={`listing-image ${className}`.trim()} src={src} alt={alt} onError={() => setFailed(true)} />;
}

export default ListingImage;
