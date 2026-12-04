import { useEffect, useRef } from "react";
import { Circle, MapContainer, Marker, Rectangle, TileLayer, useMap, useMapEvents } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useI18n } from "../i18n/I18nProvider";

const CALAPAN_CENTER: [number, number] = [13.4117, 121.1803];
const CITY_ZOOM = 13;

/** OpenStreetMap bounding box for Calapan City: south-west, north-east. */
const CALAPAN_LIMIT: L.LatLngBoundsExpression = [
  [13.274538, 121.096809],
  [13.439555, 121.275097],
];

const calapanBounds = L.latLngBounds(CALAPAN_LIMIT);

export function isInsideCalapan(lat: number, lng: number) {
  return calapanBounds.contains([lat, lng]);
}

function round6(value: number) {
  return Number(value.toFixed(6));
}

// Colors come from the theme tokens through these classes (see OwnerDashboard.css).
const pinIcon = L.divIcon({
  className: "renta-pin",
  html: '<span class="renta-pin-dot"></span>',
  iconSize: [22, 22],
  iconAnchor: [11, 11],
});

function MapClick({
  onPick,
  onOutside,
}: {
  onPick: (lat: number, lng: number) => void;
  onOutside: () => void;
}) {
  useMapEvents({
    click(event) {
      const lat = round6(event.latlng.lat);
      const lng = round6(event.latlng.lng);
      if (!isInsideCalapan(lat, lng)) {
        onOutside();
        return;
      }
      onPick(lat, lng);
    },
  });
  return null;
}

export function LockToCalapan() {
  const map = useMap();
  useEffect(() => {
    const apply = () => {
      if (map.getSize().x < 10 || map.getSize().y < 10) return;
      map.setMaxBounds(calapanBounds);
      map.options.maxBoundsViscosity = 1;
      const minZoom = map.getBoundsZoom(calapanBounds, false);
      if (Number.isFinite(minZoom)) {
        map.setMinZoom(minZoom);
        if (map.getZoom() < minZoom) map.setZoom(minZoom);
      }
    };
    apply();
    map.on("resize", apply);
    return () => {
      map.off("resize", apply);
    };
  }, [map]);
  return null;
}

/** Moves the map to a point whenever the point or zoom changes. */
export function MoveMap({ lat, lng, zoom = 15 }: { lat: number; lng: number; zoom?: number }) {
  const map = useMap();
  useEffect(() => {
    map.setView([lat, lng], zoom);
  }, [lat, lng, zoom, map]);
  return null;
}

/**
 * Recenters only when the pin was moved from outside the map (barangay center,
 * device location, editing another listing) — not after the owner clicked or
 * dragged, so their zoom level is kept.
 */
function Recenter({
  lat,
  lng,
  zoom,
  emitted,
}: {
  lat: number | null;
  lng: number | null;
  zoom: number;
  emitted: { current: string | null };
}) {
  const map = useMap();
  useEffect(() => {
    if (lat == null || lng == null) {
      emitted.current = null;
      map.setView(CALAPAN_CENTER, CITY_ZOOM);
      return;
    }
    if (emitted.current === `${lat},${lng}`) return;
    map.setView([lat, lng], zoom);
  }, [lat, lng, zoom, map, emitted]);
  return null;
}

export interface BarangayPinMapProps {
  lat: number | null;
  lng: number | null;
  onPick: (lat: number, lng: number) => void;
  onOutside: () => void;
  /** Called after the pin is dragged to a new spot inside Calapan (defaults to onPick). */
  onDragPick?: (lat: number, lng: number) => void;
  /** Device-location accuracy in meters; draws a circle around the pin. */
  accuracy?: number | null;
  /** Zoom used when the map recenters on an outside change (17 precise, 15 approximate). */
  zoom?: number;
}

function BarangayPinMap({ lat, lng, onPick, onOutside, onDragPick, accuracy, zoom = 15 }: BarangayPinMapProps) {
  const { t } = useI18n();
  const emitted = useRef<string | null>(null);
  const pin: [number, number] | null = lat != null && lng != null && isInsideCalapan(lat, lng) ? [lat, lng] : null;

  function emit(nextLat: number, nextLng: number, dragged: boolean) {
    emitted.current = `${nextLat},${nextLng}`;
    (dragged && onDragPick ? onDragPick : onPick)(nextLat, nextLng);
  }

  return (
    <MapContainer
      center={pin ?? CALAPAN_CENTER}
      zoom={pin ? zoom : CITY_ZOOM}
      minZoom={12}
      maxZoom={18}
      maxBounds={CALAPAN_LIMIT}
      maxBoundsViscosity={1}
      scrollWheelZoom
      className="renta-pin-map"
      style={{ height: "100%", minHeight: 280, width: "100%", borderRadius: "var(--sw-radius)" }}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <Rectangle
        bounds={CALAPAN_LIMIT}
        interactive={false}
        pathOptions={{ className: "renta-pin-bounds", weight: 2, dashArray: "6 6", fill: false }}
      />
      <LockToCalapan />
      <Recenter lat={pin ? pin[0] : null} lng={pin ? pin[1] : null} zoom={zoom} emitted={emitted} />
      <MapClick onPick={(nextLat, nextLng) => emit(nextLat, nextLng, false)} onOutside={onOutside} />
      {pin && accuracy != null && accuracy > 0 && (
        <Circle
          center={pin}
          radius={accuracy}
          interactive={false}
          pathOptions={{ className: "renta-pin-accuracy", weight: 1 }}
        />
      )}
      {pin && (
        <Marker
          position={pin}
          icon={pinIcon}
          draggable
          title={t("owner.map.pinTitle")}
          alt={t("owner.map.pinTitle")}
          eventHandlers={{
            dragend(event) {
              const marker = event.target as L.Marker;
              const point = marker.getLatLng();
              const nextLat = round6(point.lat);
              const nextLng = round6(point.lng);
              if (!isInsideCalapan(nextLat, nextLng)) {
                marker.setLatLng(pin);
                onOutside();
                return;
              }
              emit(nextLat, nextLng, true);
            },
          }}
        />
      )}
    </MapContainer>
  );
}

export default BarangayPinMap;
