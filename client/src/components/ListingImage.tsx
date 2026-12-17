import { useState } from "react";
import { mediaUrl } from "../lib/media";
import "./ListingImage.css";

function ListingImage({ src, alt, className = "" }: { src?: string | null; alt: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  // Photo paths like "/api/v1/media/…" load from the API host when it is separate.
  const resolved = mediaUrl(src);
  if (!resolved || failed) {
    return <div className={`listing-image-fallback ${className}`.trim()} role="img" aria-label="No photo">Photo unavailable</div>;
  }
  return <img className={`listing-image ${className}`.trim()} src={resolved} alt={alt} onError={() => setFailed(true)} />;
}

export default ListingImage;
