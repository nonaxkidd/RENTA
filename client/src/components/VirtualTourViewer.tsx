import { useEffect, useRef, useState } from "react";
import "pannellum/build/pannellum.css";
import "pannellum/build/pannellum.js";
import "./VirtualTourViewer.css";
import { sceneKey, type TourHotspotView, type TourSceneView } from "./tourShots";
import { mediaUrl } from "../lib/media";

type PannellumViewer = {
  destroy: () => void;
  resize: () => void;
  loadScene: (id: string, pitch?: number | null, yaw?: number | null, hfov?: number | null) => void;
};

function VirtualTourViewer({ scenes, hotspots }: { scenes: TourSceneView[]; hotspots: TourHotspotView[] }) {
  const container = useRef<HTMLDivElement>(null);
  const viewer = useRef<PannellumViewer | null>(null);
  const [active, setActive] = useState(0);
  const [failed, setFailed] = useState("");

  useEffect(() => {
    const host = container.current;
    const library = window.pannellum;
    if (!host || !library || scenes.length === 0) return;
    const sceneList: Record<string, unknown> = {};
    scenes.forEach((scene, index) => {
      const id = sceneKey(scene.roomName, index);
      sceneList[id] = {
        type: "equirectangular",
        panorama: mediaUrl(scene.panoramaUrl) ?? scene.panoramaUrl,
        autoLoad: true,
        yaw: scene.initialYaw,
        pitch: scene.initialPitch,
        hfov: scene.initialHfov,
        hotSpots: hotspots
          .filter((hotspot) => hotspot.sourceRoom === scene.roomName)
          .map((hotspot) => {
            const destination = scenes.findIndex((item) => item.roomName === hotspot.destinationRoom);
            if (destination < 0) return null;
            return {
              pitch: hotspot.pitch,
              yaw: hotspot.yaw,
              type: "scene",
              text: hotspot.label,
              sceneId: sceneKey(hotspot.destinationRoom, destination),
            };
          })
          .filter(Boolean),
      };
    });
    let created: PannellumViewer | null = null;
    try {
      created = library.viewer(host, {
        default: { firstScene: sceneKey(scenes[0].roomName, 0), sceneFadeDuration: 800 },
        scenes: sceneList,
      });
      viewer.current = created;
      setActive(0);
      let stopped = false;
      const fit = () => {
        if (!stopped) created?.resize();
      };
      const frame = requestAnimationFrame(fit);
      const observer = new ResizeObserver(fit);
      observer.observe(host);
      return () => {
        stopped = true;
        cancelAnimationFrame(frame);
        observer.disconnect();
        created?.destroy();
        viewer.current = null;
        host.replaceChildren();
      };
    } catch {
      setFailed("The virtual tour could not be opened.");
    }
    return () => {
      created?.destroy();
      viewer.current = null;
      host.replaceChildren();
    };
  }, [scenes, hotspots]);

  function showRoom(index: number) {
    const scene = scenes[index];
    if (!scene || !viewer.current) return;
    setFailed("");
    setActive(index);
    viewer.current.loadScene(sceneKey(scene.roomName, index), scene.initialPitch, scene.initialYaw, scene.initialHfov);
  }

  return (
    <div className="virtual-tour">
      <div className="room-tour-tabs" role="tablist" aria-label="Rooms">
        {scenes.map((scene, index) => (
          <button
            key={sceneKey(scene.roomName, index)}
            type="button"
            role="tab"
            aria-selected={index === active}
            className={index === active ? "room-tour-tab active" : "room-tour-tab"}
            onClick={() => showRoom(index)}
          >
            {scene.roomName}
          </button>
        ))}
      </div>
      <div ref={container} className="virtual-tour-stage" />
      {failed && <p className="tour-modal-note">{failed}</p>}
    </div>
  );
}

export default VirtualTourViewer;
