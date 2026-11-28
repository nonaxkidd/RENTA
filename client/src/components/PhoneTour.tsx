import { lazy, Suspense, useEffect, useRef, useState } from "react";
import api from "../services/api";
import type { TourHotspotView, TourSceneView, VirtualTourView } from "./tourShots";
import "./PhoneTour.css";

const TourCapture = lazy(() => import("./TourCapture"));
const VirtualTourViewer = lazy(() => import("./VirtualTourViewer"));

const PRESETS = ["Living Room", "Bedroom", "Kitchen", "Bathroom"];

function PhoneTour({ listingId, title, onClose }: { listingId: string; title: string; onClose: () => void }) {
  const [tour, setTour] = useState<VirtualTourView | null>(null);
  const [roomName, setRoomName] = useState(PRESETS[0]);
  const [customRoom, setCustomRoom] = useState("");
  const [hotspots, setHotspots] = useState<TourHotspotView[]>([]);
  const [scenes, setScenes] = useState<TourSceneView[]>([]);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [capturing, setCapturing] = useState(false);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [preview, setPreview] = useState(false);
  const streamRef = useRef<MediaStream | null>(null);
  const captureOpen = useRef(false);

  async function load() {
    setLoading(true);
    try {
      const response = await api.get(`/listings/${listingId}/tour`);
      const next = response.data.tour as VirtualTourView | null;
      setTour(next);
      setScenes(next?.scenes ?? []);
      setHotspots(next?.hotspots ?? []);
    } catch (error: unknown) {
      const response = (error as { response?: { data?: { message?: string } } }).response;
      setMessage(response?.data?.message || "The tour could not be loaded.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [listingId]);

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
      setMessage(`The phone blocks the camera on http. Open https://${window.location.hostname}${port}, continue past the certificate warning, then tap Capture with phone again.`);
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
      setMessage("The camera was blocked. Allow camera access for this site, then tap Capture with phone again.");
    });
  }

  function chosenRoom() {
    return roomName === "Other" ? customRoom.trim() : roomName;
  }

  async function save(status: "draft" | "published") {
    setBusy(true);
    setMessage("");
    try {
      const response = await api.put(`/listings/${listingId}/tour`, {
        status,
        hotspots,
        scenes: scenes.map((scene) => ({
          roomName: scene.roomName,
          initialYaw: Number(scene.initialYaw) || 0,
          initialPitch: Number(scene.initialPitch) || 0,
          initialHfov: Number(scene.initialHfov) || 100,
        })),
      });
      setTour(response.data.tour);
      setScenes(response.data.tour.scenes);
      setHotspots(response.data.tour.hotspots);
      setMessage(response.data.message || "Saved.");
    } catch (error: unknown) {
      const response = (error as { response?: { data?: { message?: string } } }).response;
      setMessage(response?.data?.message || "The tour could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  async function removeRoom(name: string) {
    setBusy(true);
    setMessage("");
    try {
      const response = await api.delete(`/listings/${listingId}/tour/scenes`, { data: { roomName: name } });
      setTour(response.data.tour);
      setScenes(response.data.tour.scenes);
      setHotspots(response.data.tour.hotspots);
      setMessage(response.data.message || "Room removed.");
    } catch (error: unknown) {
      const response = (error as { response?: { data?: { message?: string } } }).response;
      setMessage(response?.data?.message || "The room could not be removed.");
    } finally {
      setBusy(false);
    }
  }

  const room = chosenRoom();

  return (
    <div className="phone-tour-overlay">
      <div className="phone-tour" role="dialog" aria-label="Phone virtual tour">
        <div className="phone-tour-bar">
          <div>
            <p className="phone-tour-kicker">Phone tour</p>
            <h2>{title}</h2>
          </div>
          <button type="button" onClick={onClose}>Close</button>
        </div>
        <p className="phone-tour-note">
          Stand in the middle of the room and follow the 10 photo guide: a full turn, then the ceiling and the floor.
          Overlap each shot. A partial room still stitches: the part you could not photograph stays dark.
          Tenants only see the tour after you publish it. A finished 2:1 photo can still be uploaded under 360° rooms.
        </p>
        {loading ? <p>Loading the tour...</p> : scenes.length === 0 ? <p>No rooms yet. Capture one to start a private draft.</p> : (
          <div className="phone-tour-rooms">
            {scenes.map((scene) => (
              <article key={scene.roomName}>
                <img src={scene.thumbnailUrl} alt="" />
                <div>
                  <strong>{scene.roomName}</strong>
                  <label>Yaw <input type="number" value={scene.initialYaw} onChange={(event) => setScenes((current) => current.map((item) => item.roomName === scene.roomName ? { ...item, initialYaw: Number(event.target.value) } : item))} /></label>
                  <label>Pitch <input type="number" value={scene.initialPitch} onChange={(event) => setScenes((current) => current.map((item) => item.roomName === scene.roomName ? { ...item, initialPitch: Number(event.target.value) } : item))} /></label>
                  <label>Zoom <input type="number" value={scene.initialHfov} onChange={(event) => setScenes((current) => current.map((item) => item.roomName === scene.roomName ? { ...item, initialHfov: Number(event.target.value) } : item))} /></label>
                  <button type="button" onClick={() => void removeRoom(scene.roomName)} disabled={busy}>Remove</button>
                </div>
              </article>
            ))}
          </div>
        )}
        {scenes.length > 1 && (
          <div className="phone-tour-links">
            <h3>Room links</h3>
            {hotspots.map((hotspot, index) => (
              <div key={`${hotspot.sourceRoom}-${index}`} className="phone-tour-link">
                <select value={hotspot.sourceRoom} onChange={(event) => setHotspots((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, sourceRoom: event.target.value } : item))}>
                  {scenes.map((scene) => <option key={scene.roomName}>{scene.roomName}</option>)}
                </select>
                <select value={hotspot.destinationRoom} onChange={(event) => setHotspots((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, destinationRoom: event.target.value, label: `Go to ${event.target.value}` } : item))}>
                  {scenes.map((scene) => <option key={scene.roomName}>{scene.roomName}</option>)}
                </select>
                <input type="number" aria-label="Link yaw" value={hotspot.yaw} onChange={(event) => setHotspots((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, yaw: Number(event.target.value) } : item))} />
                <input type="number" aria-label="Link pitch" value={hotspot.pitch} onChange={(event) => setHotspots((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, pitch: Number(event.target.value) } : item))} />
                <button type="button" onClick={() => setHotspots((current) => current.filter((_, itemIndex) => itemIndex !== index))}>Remove</button>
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
              Add room link
            </button>
          </div>
        )}
        <div className="phone-tour-capture">
          <label>
            Room
            <select value={roomName} onChange={(event) => setRoomName(event.target.value)}>
              {PRESETS.map((preset) => <option key={preset}>{preset}</option>)}
              <option>Other</option>
            </select>
          </label>
          {roomName === "Other" && (
            <input value={customRoom} maxLength={40} placeholder="Room name" onChange={(event) => setCustomRoom(event.target.value)} />
          )}
          <button type="button" disabled={!room || busy} onClick={openCamera}>Capture with phone</button>
        </div>
        <div className="phone-tour-actions">
          <button type="button" disabled={busy || scenes.length === 0} onClick={() => setPreview(true)}>Preview</button>
          <button type="button" disabled={busy || !tour} onClick={() => void save("draft")}>Save draft</button>
          <button type="button" disabled={busy || scenes.length === 0} onClick={() => void save("published")}>
            {tour?.status === "published" ? "Update published tour" : "Publish"}
          </button>
        </div>
        {message && <p className="phone-tour-message">{message}</p>}
        <p className="phone-tour-status">{tour ? `Status: ${tour.status}` : "Status: not started"}</p>
      </div>
      {capturing && room && (
        <Suspense fallback={<p className="phone-tour-wait">Opening the camera...</p>}>
          <TourCapture
            listingId={listingId}
            roomName={room}
            stream={stream}
            onClose={closeCapture}
            onStitched={(note) => {
              closeCapture();
              setMessage(note);
              void load();
            }}
          />
        </Suspense>
      )}
      {preview && scenes.length > 0 && (
        <div className="phone-tour-preview">
          <button type="button" onClick={() => setPreview(false)}>Close preview</button>
          <Suspense fallback={<p>Opening the tour...</p>}>
            <VirtualTourViewer scenes={scenes} hotspots={hotspots} />
          </Suspense>
        </div>
      )}
    </div>
  );
}

export default PhoneTour;
