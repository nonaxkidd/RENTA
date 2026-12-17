// Price pins for the landing map. Pins that would overlap on screen at the
// current zoom are drawn as one "N places" pin; clicking it zooms in, and once
// the map is zoomed far in it lists the places instead.
import { useMemo, useState } from "react";
import { Marker, Popup, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";

export interface PricePinItem {
  id: string;
  title: string;
  lat: number;
  lng: number;
  price: number;
}

interface Cluster {
  key: string;
  items: PricePinItem[];
  lat: number;
  lng: number;
}

/** A pin label is about this wide and tall; closer pins than this overlap. */
const OVERLAP_X = 76;
const OVERLAP_Y = 34;
/** From this zoom on, a group opens a list instead of zooming further. */
const LIST_ZOOM = 17;

const peso = (value: number) => `₱${value.toLocaleString()}`;

function priceIcon(label: string, extraClass = "") {
  return L.divIcon({
    className: "price-marker-wrapper",
    html: `<div class="price-pin verified${extraClass}">${label}</div>`,
    iconSize: [70, 30],
    iconAnchor: [35, 15],
  });
}

export default function PriceClusterMarkers({
  items,
  onOpen,
}: {
  items: PricePinItem[];
  onOpen: (id: string) => void;
}) {
  const map = useMap();
  const [zoom, setZoom] = useState(() => map.getZoom());
  useMapEvents({ zoomend: () => setZoom(map.getZoom()) });

  const clusters = useMemo<Cluster[]>(() => {
    const sorted = [...items].sort((a, b) => a.price - b.price);
    const groups: { x: number; y: number; items: PricePinItem[] }[] = [];
    for (const item of sorted) {
      const point = map.project([item.lat, item.lng], zoom);
      const group = groups.find((g) => Math.abs(g.x - point.x) < OVERLAP_X && Math.abs(g.y - point.y) < OVERLAP_Y);
      if (group) group.items.push(item);
      else groups.push({ x: point.x, y: point.y, items: [item] });
    }
    return groups.map((g) => ({
      key: g.items.map((i) => i.id).join("|"),
      items: g.items,
      lat: g.items.reduce((sum, i) => sum + i.lat, 0) / g.items.length,
      lng: g.items.reduce((sum, i) => sum + i.lng, 0) / g.items.length,
    }));
  }, [items, map, zoom]);

  const icons = useMemo(
    () =>
      new Map(
        clusters.map((c) => [
          c.key,
          c.items.length === 1
            ? priceIcon(peso(c.items[0].price))
            : priceIcon(`${c.items.length} places · from ${peso(c.items[0].price)}`, " cluster"),
        ]),
      ),
    [clusters],
  );

  return (
    <>
      {clusters.map((cluster) => {
        const single = cluster.items.length === 1;
        const showList = !single && zoom >= LIST_ZOOM;
        return (
          <Marker
            key={cluster.key}
            position={[cluster.lat, cluster.lng]}
            icon={icons.get(cluster.key)}
            title={single ? cluster.items[0].title : `${cluster.items.length} places`}
            eventHandlers={{
              click: () => {
                if (single) onOpen(cluster.items[0].id);
                else if (!showList) {
                  const bounds = L.latLngBounds(cluster.items.map((i) => [i.lat, i.lng] as [number, number]));
                  map.fitBounds(bounds, { padding: [80, 80], maxZoom: LIST_ZOOM });
                }
              },
            }}
          >
            {showList && (
              <Popup className="price-cluster-popup">
                <ul className="price-cluster-list">
                  {cluster.items.map((item) => (
                    <li key={item.id}>
                      <button type="button" onClick={() => onOpen(item.id)}>
                        <span>{item.title}</span>
                        <strong>{peso(item.price)}</strong>
                      </button>
                    </li>
                  ))}
                </ul>
              </Popup>
            )}
          </Marker>
        );
      })}
    </>
  );
}
