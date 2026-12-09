import { useEffect, useRef, useState } from "react";
import api from "../services/api";
import { useI18n } from "../i18n/I18nProvider";
import { apiErrorCode, apiErrorMessage } from "../lib/apiError";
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
  onStitchUnavailable,
}: {
  listingId: string;
  roomName: string;
  stream: MediaStream | null;
  onClose: () => void;
  onStitched: (message: string) => void;
  /** The server cannot stitch (503 STITCH_UNAVAILABLE, e.g. on Vercel). */
  onStitchUnavailable?: (message: string) => void;
}) {
  const { t } = useI18n();
  const video = useRef<HTMLVideoElement>(null);
  const origin = useRef<number | null>(null);
  const shotsRef = useRef<(Capture | null)[]>([]);
  const [shots, setShots] = useState<(Capture | null)[]>(() => TOUR_SHOTS.map(() => null));
  const [index, setIndex] = useState(0);
  const [heading, setHeading] = useState<number | null>(null);
  const [tilt, setTilt] = useState<number | null>(null);
  const [sensorNote, setSensorNote] = useState(() => t("owner.capture.sensorStart"));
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
      if (!stopped) setMessage(t("owner.capture.previewFailed"));
    });
    return () => {
      stopped = true;
    };
  }, [stream, t]);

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
      setSensorNote(t("owner.capture.sensorNoPermissionApi"));
      return;
    }
    try {
      const result = await ask();
      setSensorNote(result === "granted" ? t("owner.capture.sensorGranted") : t("owner.capture.sensorDenied"));
    } catch {
      setSensorNote(t("owner.capture.sensorDenied"));
    }
  }

  function aim() {
    const shot = TOUR_SHOTS[index];
    if (!shot || shot.pitch !== 0) {
      if (tilt == null || shot.pitch === 0) return t("owner.capture.aimUseInstruction");
      if (shot.pitch > 0 && tilt < 40) return t("owner.capture.aimTiltUp");
      if (shot.pitch < 0 && tilt > 50) return t("owner.capture.aimTiltDown");
      return t("owner.capture.aimLinedUp");
    }
    if (heading == null) return t("owner.capture.aimLineUp");
    const delta = wrapDegrees(shot.yaw - heading);
    if (Math.abs(delta) <= 18) return t("owner.capture.aimLinedUp");
    return delta > 0 ? t("owner.capture.aimTurnRight") : t("owner.capture.aimTurnLeft");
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
      setMessage(t("owner.capture.photoFailed"));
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
      setMessage(t("owner.capture.needAllPhotos"));
      return;
    }
    setBusy(true);
    setMessage(t("owner.capture.stitching"));
    try {
      const body = new FormData();
      body.append("roomName", roomName);
      shots.forEach((shot, shotIndex) => {
        if (shot) body.append("photos", shot.blob, `${TOUR_SHOTS[shotIndex].key}.jpg`);
      });
      const response = await api.post(`/listings/${listingId}/tour/stitch`, body, { timeout: 180000 });
      const data: unknown = response.data;
      const note = typeof data === "object" && data !== null && typeof (data as { message?: unknown }).message === "string"
        ? (data as { message: string }).message
        : "";
      onStitched(note || t("owner.capture.stitched"));
    } catch (error: unknown) {
      setBusy(false);
      if (apiErrorCode(error) === "STITCH_UNAVAILABLE") {
        const note = `${apiErrorMessage(error, t("owner.capture.stitchUnavailable"))} ${t("owner.capture.stitchUnavailableHint")}`;
        if (onStitchUnavailable) {
          onStitchUnavailable(note);
          return;
        }
        setMessage(note);
        return;
      }
      setMessage(apiErrorMessage(error, t("owner.capture.stitchFailed")));
    }
  }

  const done = shots.filter(Boolean).length;
  const shot = TOUR_SHOTS[index];

  return (
    <div className="capture-screen">
      <div className="capture-bar">
        <button type="button" onClick={onClose} disabled={busy}>{t("common.cancel")}</button>
        <strong>{roomName}</strong>
        <span>{t("owner.capture.progress", { done, total: TOUR_SHOTS.length })}</span>
      </div>
      <div className="capture-progress" aria-hidden="true">
        <span style={{ width: `${(done / TOUR_SHOTS.length) * 100}%` }} />
      </div>
      <div className="capture-stage">
        <video ref={video} playsInline muted autoPlay />
        {!cameraReady && <p className="capture-wait">{message || t("owner.tour.openingCamera")}</p>}
      </div>
      <div className="capture-guide">
        <p className="capture-step">{shot ? t(`owner.capture.shot.${shot.key}.label`) : ""}</p>
        <p>{shot ? t(`owner.capture.shot.${shot.key}.hint`) : ""}</p>
        <p className="capture-aim" aria-live="polite">{aim()}</p>
        <button type="button" className="capture-sensor" onClick={() => void enableSensors()}>{t("owner.capture.useMotion")}</button>
        <p className="capture-note">{sensorNote}</p>
      </div>
      <div className="capture-actions">
        <button type="button" className="capture-shutter" onClick={() => void capture()} disabled={!cameraReady || busy}>
          {shots[index] ? t("owner.capture.retake") : t("owner.capture.capture")}
        </button>
        <button type="button" className="capture-stitch" onClick={() => void stitch()} disabled={busy || done < TOUR_SHOTS.length}>
          {busy ? t("owner.capture.stitchingShort") : t("owner.capture.stitch")}
        </button>
      </div>
      <div className="capture-strip">
        {TOUR_SHOTS.map((item, shotIndex) => (
          <div key={item.key} className={shotIndex === index ? "capture-thumb active" : "capture-thumb"}>
            <button
              type="button"
              className="capture-thumb-open"
              aria-label={t("owner.capture.openShot", { number: shotIndex + 1 })}
              aria-current={shotIndex === index ? "step" : undefined}
              onClick={() => setIndex(shotIndex)}
            >
              {shots[shotIndex] ? <img src={shots[shotIndex].url} alt="" /> : <span>{shotIndex + 1}</span>}
            </button>
            {shots[shotIndex] && (
              <button type="button" className="capture-delete" onClick={() => removeShot(shotIndex)} aria-label={t("owner.capture.deletePhoto")}>
                ×
              </button>
            )}
          </div>
        ))}
      </div>
      <div aria-live="polite">{message && cameraReady && <p className="capture-message">{message}</p>}</div>
    </div>
  );
}

export default TourCapture;
