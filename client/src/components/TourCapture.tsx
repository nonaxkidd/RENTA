import { useEffect, useRef, useState } from "react";
import api from "../services/api";
import { TOUR_SHOTS } from "./tourShots";
import "./TourCapture.css";

type Capture = { blob: Blob; url: string };

function wrapDegrees(value: number) {
  const turn = ((value % 360) + 360) % 360;
  return turn > 180 ? turn - 360 : turn;
}

function TourCapture({
  listingId,
  roomName,
  stream,
  onClose,
  onStitched,
}: {
  listingId: string;
  roomName: string;
  stream: MediaStream | null;
  onClose: () => void;
  onStitched: (message: string) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const origin = useRef<number | null>(null);
  const shotsRef = useRef<(Capture | null)[]>([]);
  const [shots, setShots] = useState<(Capture | null)[]>(() => TOUR_SHOTS.map(() => null));
  const [index, setIndex] = useState(0);
  const [heading, setHeading] = useState<number | null>(null);
  const [tilt, setTilt] = useState<number | null>(null);
  const [sensorNote, setSensorNote] = useState("Point the phone, then tap Capture when the instruction matches the view.");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);

  useEffect(() => {
    const node = video.current;
    if (!node || !stream) return;
    node.srcObject = stream;
    let stopped = false;
    node.play().then(() => {
      if (!stopped) setCameraReady(true);
    }).catch(() => {
      if (!stopped) setMessage("The camera opened, but the preview did not start. Allow camera access and try again.");
    });
    return () => {
      stopped = true;
    };
  }, [stream]);

  useEffect(() => {
    shotsRef.current = shots;
  }, [shots]);

  useEffect(() => () => {
    shotsRef.current.forEach((shot) => {
      if (shot) URL.revokeObjectURL(shot.url);
    });
  }, []);

  useEffect(() => {
    function onOrientation(event: DeviceOrientationEvent) {
      const compass = (event as DeviceOrientationEvent & { webkitCompassHeading?: number }).webkitCompassHeading;
      const nextHeading = typeof compass === "number" ? compass : event.alpha == null ? null : (360 - event.alpha) % 360;
      if (nextHeading != null) {
        if (origin.current == null) origin.current = nextHeading;
        setHeading(wrapDegrees(nextHeading - origin.current));
      }
      if (event.beta != null) setTilt(event.beta);
    }
    window.addEventListener("deviceorientation", onOrientation);
    return () => window.removeEventListener("deviceorientation", onOrientation);
  }, []);

  async function enableSensors() {
    const ask = (DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> }).requestPermission;
    if (!ask) {
      setSensorNote("If the turn guide stays blank, line yourself up and tap Capture.");
      return;
    }
    try {
      const result = await ask();
      setSensorNote(result === "granted"
        ? "Turn until the guide says you are lined up, then tap Capture."
        : "Motion access was denied. Line yourself up and tap Capture for each step.");
    } catch {
      setSensorNote("Motion access was denied. Line yourself up and tap Capture for each step.");
    }
  }

  function aim() {
    const shot = TOUR_SHOTS[index];
    if (!shot || shot.pitch !== 0) {
      if (tilt == null || shot.pitch === 0) return "Use the instruction, then tap Capture.";
      if (shot.pitch > 0 && tilt < 40) return "Tilt the phone up toward the ceiling.";
      if (shot.pitch < 0 && tilt > 50) return "Tilt the phone down toward the floor.";
      return "Lined up. Tap Capture.";
    }
    if (heading == null) return "Line yourself up with the instruction, then tap Capture.";
    const delta = wrapDegrees(shot.yaw - heading);
    if (Math.abs(delta) <= 18) return "Lined up. Tap Capture.";
    return delta > 0 ? "Turn right." : "Turn left.";
  }

  async function capture() {
    const frame = video.current;
    if (!frame || !frame.videoWidth) return;
    const scale = Math.min(1, 1280 / frame.videoWidth);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(frame.videoWidth * scale);
    canvas.height = Math.round(frame.videoHeight * scale);
    canvas.getContext("2d")?.drawImage(frame, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (!blob) {
      setMessage("That photo could not be saved. Try again.");
      return;
    }
    const url = URL.createObjectURL(blob);
    setShots((current) => current.map((item, itemIndex) => {
      if (itemIndex !== index) return item;
      if (item) URL.revokeObjectURL(item.url);
      return { blob, url };
    }));
    setMessage("");
    const nextEmpty = shots.findIndex((item, itemIndex) => itemIndex !== index && !item);
    if (nextEmpty >= 0) setIndex(nextEmpty);
  }

  function removeShot(shotIndex: number) {
    setShots((current) => current.map((item, itemIndex) => {
      if (itemIndex !== shotIndex) return item;
      if (item) URL.revokeObjectURL(item.url);
      return null;
    }));
    setIndex(shotIndex);
  }

  async function stitch() {
    if (shots.some((shot) => !shot)) {
      setMessage("Capture every guided photo before stitching.");
      return;
    }
    setBusy(true);
    setMessage("Stitching the room. This can take a minute.");
    try {
      const body = new FormData();
      body.append("roomName", roomName);
      shots.forEach((shot, shotIndex) => {
        if (shot) body.append("photos", shot.blob, `${TOUR_SHOTS[shotIndex].key}.jpg`);
      });
      const response = await api.post(`/listings/${listingId}/tour/stitch`, body, { timeout: 180000 });
      onStitched(response.data.message || "Room stitched.");
    } catch (error: unknown) {
      const response = (error as { response?: { data?: { message?: string } } }).response;
      setMessage(response?.data?.message || "The photos could not be stitched.");
      setBusy(false);
    }
  }

  const done = shots.filter(Boolean).length;
  const shot = TOUR_SHOTS[index];

  return (
    <div className="capture-screen">
      <div className="capture-bar">
        <button type="button" onClick={onClose} disabled={busy}>Cancel</button>
        <strong>{roomName}</strong>
        <span>{done} / {TOUR_SHOTS.length}</span>
      </div>
      <div className="capture-progress" aria-hidden="true">
        <span style={{ width: `${(done / TOUR_SHOTS.length) * 100}%` }} />
      </div>
      <div className="capture-stage">
        <video ref={video} playsInline muted autoPlay />
        {!cameraReady && <p className="capture-wait">{message || "Opening the camera..."}</p>}
      </div>
      <div className="capture-guide">
        <p className="capture-step">{shot?.label}</p>
        <p>{shot?.hint}</p>
        <p className="capture-aim">{aim()}</p>
        <button type="button" className="capture-sensor" onClick={() => void enableSensors()}>Use motion guide</button>
        <p className="capture-note">{sensorNote}</p>
      </div>
      <div className="capture-actions">
        <button type="button" className="capture-shutter" onClick={() => void capture()} disabled={!cameraReady || busy}>
          {shots[index] ? "Retake" : "Capture"}
        </button>
        <button type="button" className="capture-stitch" onClick={() => void stitch()} disabled={busy || done < TOUR_SHOTS.length}>
          {busy ? "Stitching..." : "Stitch panorama"}
        </button>
      </div>
      <div className="capture-strip">
        {TOUR_SHOTS.map((item, shotIndex) => (
          <div key={item.key} className={shotIndex === index ? "capture-thumb active" : "capture-thumb"}>
            <button type="button" className="capture-thumb-open" onClick={() => setIndex(shotIndex)}>
              {shots[shotIndex] ? <img src={shots[shotIndex].url} alt="" /> : <span>{shotIndex + 1}</span>}
            </button>
            {shots[shotIndex] && (
              <button type="button" className="capture-delete" onClick={() => removeShot(shotIndex)} aria-label="Delete photo">
                ×
              </button>
            )}
          </div>
        ))}
      </div>
      {message && cameraReady && <p className="capture-message">{message}</p>}
    </div>
  );
}

export default TourCapture;
