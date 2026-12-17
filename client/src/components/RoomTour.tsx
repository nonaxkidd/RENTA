import { useEffect, useRef, useState } from "react";
import { Viewer } from "@photo-sphere-viewer/core";
import "@photo-sphere-viewer/core/index.css";
import type { RoomPanorama } from "./panoramaRooms";
import { mediaUrl } from "../lib/media";

function panoramaSrc(url: string) {
  const src = mediaUrl(url) ?? url;
  const join = src.includes("?") ? "&" : "?";
  return `${src}${join}psv=${Math.random().toString(36).slice(2)}`;
}

function RoomTour({ rooms }: { rooms: RoomPanorama[] }) {
  const container = useRef<HTMLDivElement>(null);
  const viewer = useRef<Viewer | null>(null);
  const roomIndex = useRef(0);
  const shownUrl = useRef("");
  const [active, setActive] = useState(0);
  const [failed, setFailed] = useState("");

  useEffect(() => {
    const host = container.current;
    if (!host) return;
    const url = rooms[roomIndex.current]?.url ?? rooms[0]?.url ?? "";
    shownUrl.current = url;
    let created: Viewer | null = null;
    try {
      created = new Viewer({
        container: host,
        panorama: url ? panoramaSrc(url) : url,
        navbar: ["zoom", "fullscreen"],
        mousewheel: true,
        touchmoveTwoFingers: false,
      });
      viewer.current = created;
    } catch {
      setFailed("The 360° tour could not be opened.");
    }
    return () => {
      created?.destroy();
      viewer.current = null;
    };
  }, [rooms]);

  useEffect(() => {
    roomIndex.current = active;
    const url = rooms[active]?.url;
    if (!viewer.current || !url || url === shownUrl.current) return;
    shownUrl.current = url;
    void viewer.current.setPanorama(panoramaSrc(url)).catch(() => setFailed("That room could not be opened."));
  }, [active, rooms]);

  return (
    <div className="room-tour">
      <div className="room-tour-tabs" role="tablist" aria-label="Rooms">
        {rooms.map((room, index) => (
          <button
            key={`${room.label}-${index}`}
            type="button"
            role="tab"
            aria-selected={index === active}
            className={index === active ? "room-tour-tab active" : "room-tour-tab"}
            onClick={() => { setFailed(""); setActive(index); }}
          >
            {room.label}
          </button>
        ))}
      </div>
      <div ref={container} className="room-tour-stage" />
      {failed && <p className="tour-modal-note">{failed}</p>}
    </div>
  );
}

export default RoomTour;
