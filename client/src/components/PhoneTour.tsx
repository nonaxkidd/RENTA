import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import api from "../services/api";
import { useI18n } from "../i18n/I18nProvider";
import { apiErrorMessage } from "../lib/apiError";
import type { TourHotspotView, TourSceneView, VirtualTourView } from "./tourShots";
import "./PhoneTour.css";
import { mediaUrl } from "../lib/media";

const TourCapture = lazy(() => import("./TourCapture"));
const VirtualTourViewer = lazy(() => import("./VirtualTourViewer"));

// Room names are saved with the tour and shown to tenants, so the values stay as data.
const PRESETS = ["Living Room", "Bedroom", "Kitchen", "Bathroom"] as const;
const PRESET_KEYS: Record<(typeof PRESETS)[number], string> = {
  "Living Room": "owner.tour.room.livingRoom",
  Bedroom: "owner.tour.room.bedroom",
  Kitchen: "owner.tour.room.kitchen",
  Bathroom: "owner.tour.room.bathroom",
};
const OTHER = "Other";

interface PhoneTourProps {
  listingId: string;
  title: string;
  onClose: () => void;
  /** Opens the listing form so the owner can upload a finished 360° photo instead. */
  onUploadPanorama?: () => void;
}

function readTour(value: unknown): VirtualTourView | null {
  if (typeof value !== "object" || value === null) return null;
  const tour = (value as { tour?: unknown }).tour;
  return typeof tour === "object" && tour !== null ? (tour as VirtualTourView) : null;
}

function readMessage(value: unknown): string {
  if (typeof value !== "object" || value === null) return "";
  const message = (value as { message?: unknown }).message;
  return typeof message === "string" ? message : "";
}

function PhoneTour({ listingId, title, onClose, onUploadPanorama }: PhoneTourProps) {
  const { t } = useI18n();
  const [tour, setTour] = useState<VirtualTourView | null>(null);
  const [roomName, setRoomName] = useState<string>(PRESETS[0]);
  const [customRoom, setCustomRoom] = useState("");
  const [hotspots, setHotspots] = useState<TourHotspotView[]>([]);
  const [scenes, setScenes] = useState<TourSceneView[]>([]);
  const [message, setMessage] = useState("");
  const [stitchUnavailable, setStitchUnavailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [preview, setPreview] = useState(false);
  const streamRef = useRef<MediaStream | null>(null);
  const captureOpen = useRef(false);

  function applyTour(next: VirtualTourView | null) {
    setTour(next);
    setScenes(next?.scenes ?? []);
    setHotspots(next?.hotspots ?? []);
  }

  const fetchTour = useCallback(
    () => api.get<unknown>(`/listings/${listingId}/tour`).then((response) => readTour(response.data)),
    [listingId],
  );

  useEffect(() => {
    let active = true;
    fetchTour()
      .then((next) => {
        if (!active) return;
        setTour(next);
        setScenes(next?.scenes ?? []);
        setHotspots(next?.hotspots ?? []);
      })
      .catch((error: unknown) => {
        if (active) setMessage(apiErrorMessage(error, t("owner.tour.loadFailed")));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [fetchTour, t]);

  function reload() {
    setLoading(true);
    fetchTour()
      .then(applyTour)
      .catch((error: unknown) => setMessage(apiErrorMessage(error, t("owner.tour.loadFailed"))))
      .finally(() => setLoading(false));
  }

  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  function closeCapture() {
    captureOpen.current = false;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setStream(null);
    setCapturing(false);
  }

  function openCamera() {
    setMessage("");
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      const port = window.location.port ? `:${window.location.port}` : "";
      setMessage(t("owner.tour.cameraNeedsHttps", { url: `https://${window.location.hostname}${port}` }));
      return;
    }
    const pending = navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } },
    });
    captureOpen.current = true;
    setCapturing(true);
    pending.then((next) => {
      if (!captureOpen.current) {
        next.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = next;
      setStream(next);
    }).catch(() => {
      closeCapture();
      setMessage(t("owner.tour.cameraBlocked"));
    });
  }

  function chosenRoom() {
    return roomName === OTHER ? customRoom.trim() : roomName;
  }

  async function save(status: "draft" | "published") {
    setBusy(true);
    setMessage("");
    try {
      const response = await api.put<unknown>(`/listings/${listingId}/tour`, {
        status,
        hotspots,
        scenes: scenes.map((scene) => ({
          roomName: scene.roomName,
          initialYaw: Number(scene.initialYaw) || 0,
          initialPitch: Number(scene.initialPitch) || 0,
          initialHfov: Number(scene.initialHfov) || 100,
        })),
      });
      applyTour(readTour(response.data));
      setMessage(readMessage(response.data) || t("owner.tour.saved"));
    } catch (error: unknown) {
      setMessage(apiErrorMessage(error, t("owner.tour.saveFailed")));
    } finally {
      setBusy(false);
    }
  }

  async function removeRoom(name: string) {
    setBusy(true);
    setMessage("");
    try {
      const response = await api.delete<unknown>(`/listings/${listingId}/tour/scenes`, { data: { roomName: name } });
      applyTour(readTour(response.data));
      setMessage(readMessage(response.data) || t("owner.tour.roomRemoved"));
    } catch (error: unknown) {
      setMessage(apiErrorMessage(error, t("owner.tour.removeFailed")));
    } finally {
      setBusy(false);
    }
  }

  const room = chosenRoom();
  const statusLabel = tour
    ? t(tour.status === "published" ? "owner.tour.statusPublished" : "owner.tour.statusDraft")
    : t("owner.tour.statusNotStarted");

  return (
    <div className="phone-tour-overlay">
      <div className="phone-tour" role="dialog" aria-modal="true" aria-labelledby="phone-tour-title">
        <div className="phone-tour-bar">
          <div>
            <p className="phone-tour-kicker">{t("owner.tour.kicker")}</p>
            <h2 id="phone-tour-title">{title}</h2>
          </div>
          <button type="button" onClick={onClose}>{t("common.close")}</button>
        </div>
        <p className="phone-tour-note">{t("owner.tour.note")}</p>
        {loading ? <p>{t("owner.tour.loading")}</p> : scenes.length === 0 ? <p>{t("owner.tour.empty")}</p> : (
          <div className="phone-tour-rooms">
            {scenes.map((scene) => (
              <article key={scene.roomName}>
                <img src={mediaUrl(scene.thumbnailUrl)} alt="" />
                <div>
                  <strong>{scene.roomName}</strong>
                  <label>{t("owner.tour.yaw")} <input type="number" value={scene.initialYaw} onChange={(event) => setScenes((current) => current.map((item) => item.roomName === scene.roomName ? { ...item, initialYaw: Number(event.target.value) } : item))} /></label>
                  <label>{t("owner.tour.pitch")} <input type="number" value={scene.initialPitch} onChange={(event) => setScenes((current) => current.map((item) => item.roomName === scene.roomName ? { ...item, initialPitch: Number(event.target.value) } : item))} /></label>
                  <label>{t("owner.tour.zoom")} <input type="number" value={scene.initialHfov} onChange={(event) => setScenes((current) => current.map((item) => item.roomName === scene.roomName ? { ...item, initialHfov: Number(event.target.value) } : item))} /></label>
                  <button type="button" onClick={() => void removeRoom(scene.roomName)} disabled={busy}>{t("common.remove")}</button>
                </div>
              </article>
            ))}
          </div>
        )}
        {scenes.length > 1 && (
          <div className="phone-tour-links">
            <h3>{t("owner.tour.roomLinks")}</h3>
            {hotspots.map((hotspot, index) => (
              <div key={`${hotspot.sourceRoom}-${index}`} className="phone-tour-link">
                <select aria-label={t("owner.tour.linkFrom")} value={hotspot.sourceRoom} onChange={(event) => setHotspots((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, sourceRoom: event.target.value } : item))}>
                  {scenes.map((scene) => <option key={scene.roomName}>{scene.roomName}</option>)}
                </select>
                <select aria-label={t("owner.tour.linkTo")} value={hotspot.destinationRoom} onChange={(event) => setHotspots((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, destinationRoom: event.target.value, label: `Go to ${event.target.value}` } : item))}>
                  {scenes.map((scene) => <option key={scene.roomName}>{scene.roomName}</option>)}
                </select>
                <input type="number" aria-label={t("owner.tour.linkYaw")} value={hotspot.yaw} onChange={(event) => setHotspots((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, yaw: Number(event.target.value) } : item))} />
                <input type="number" aria-label={t("owner.tour.linkPitch")} value={hotspot.pitch} onChange={(event) => setHotspots((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, pitch: Number(event.target.value) } : item))} />
                <button type="button" onClick={() => setHotspots((current) => current.filter((_, itemIndex) => itemIndex !== index))}>{t("common.remove")}</button>
              </div>
            ))}
            <button
              type="button"
              onClick={() => setHotspots((current) => [...current, {
                sourceRoom: scenes[0].roomName,
                destinationRoom: scenes[1].roomName,
                yaw: 0,
                pitch: 0,
                label: `Go to ${scenes[1].roomName}`,
              }])}
            >
              {t("owner.tour.addRoomLink")}
            </button>
          </div>
        )}
        <div className="phone-tour-capture">
          <label>
            {t("owner.tour.room")}
            <select value={roomName} onChange={(event) => setRoomName(event.target.value)}>
              {PRESETS.map((preset) => <option key={preset} value={preset}>{t(PRESET_KEYS[preset])}</option>)}
              <option value={OTHER}>{t("owner.tour.room.other")}</option>
            </select>
          </label>
          {roomName === OTHER && (
            <input
              value={customRoom}
              maxLength={40}
              aria-label={t("owner.tour.roomName")}
              placeholder={t("owner.tour.roomName")}
              onChange={(event) => setCustomRoom(event.target.value)}
            />
          )}
          <button type="button" disabled={!room || busy || stitchUnavailable} onClick={openCamera}>{t("owner.tour.capture")}</button>
        </div>
        <div className="phone-tour-actions">
          <button type="button" disabled={busy || scenes.length === 0} onClick={() => setPreview(true)}>{t("owner.tour.preview")}</button>
          <button type="button" disabled={busy || !tour} onClick={() => void save("draft")}>{t("owner.tour.saveDraft")}</button>
          <button type="button" disabled={busy || scenes.length === 0} onClick={() => void save("published")}>
            {tour?.status === "published" ? t("owner.tour.updatePublished") : t("owner.tour.publish")}
          </button>
        </div>
        <div aria-live="polite">
          {message && <p className="phone-tour-message">{message}</p>}
          {stitchUnavailable && onUploadPanorama && (
            <button type="button" onClick={onUploadPanorama}>{t("owner.tour.uploadInstead")}</button>
          )}
        </div>
        <p className="phone-tour-status">{t("owner.tour.status", { status: statusLabel })}</p>
      </div>
      {capturing && room && (
        <Suspense fallback={<p className="phone-tour-wait">{t("owner.tour.openingCamera")}</p>}>
          <TourCapture
            listingId={listingId}
            roomName={room}
            stream={stream}
            onClose={closeCapture}
            onStitched={(note) => {
              closeCapture();
              setMessage(note);
              reload();
            }}
            onStitchUnavailable={(note) => {
              closeCapture();
              setStitchUnavailable(true);
              setMessage(note);
            }}
          />
        </Suspense>
      )}
      {preview && scenes.length > 0 && (
        <div className="phone-tour-preview">
          <button type="button" onClick={() => setPreview(false)}>{t("owner.tour.closePreview")}</button>
          <Suspense fallback={<p>{t("owner.tour.openingTour")}</p>}>
            <VirtualTourViewer scenes={scenes} hotspots={hotspots} />
          </Suspense>
        </div>
      )}
    </div>
  );
}

export default PhoneTour;
