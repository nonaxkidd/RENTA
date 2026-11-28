export interface TourShot {
  key: string;
  label: string;
  hint: string;
  yaw: number;
  pitch: number;
}

export const TOUR_SHOTS: TourShot[] = [
  { key: "0", label: "Face a corner of the room", hint: "Stand in the middle and hold the phone upright.", yaw: 0, pitch: 0 },
  { key: "45", label: "Turn right, about 45°", hint: "Keep part of the previous view in the frame.", yaw: 45, pitch: 0 },
  { key: "90", label: "Turn right, about 90°", hint: "Overlap the last photo.", yaw: 90, pitch: 0 },
  { key: "135", label: "Turn right, about 135°", hint: "Overlap the last photo.", yaw: 135, pitch: 0 },
  { key: "180", label: "Face the opposite wall", hint: "You should be halfway around the room.", yaw: 180, pitch: 0 },
  { key: "225", label: "Turn right, about 225°", hint: "Overlap the last photo.", yaw: 225, pitch: 0 },
  { key: "270", label: "Turn right, about 270°", hint: "Overlap the last photo.", yaw: 270, pitch: 0 },
  { key: "315", label: "Turn right, about 315°", hint: "The first corner should come back into view.", yaw: 315, pitch: 0 },
  { key: "up", label: "Tilt up to the ceiling", hint: "Include the ceiling and the tops of the walls.", yaw: 0, pitch: 55 },
  { key: "down", label: "Tilt down to the floor", hint: "Include the floor and the bottoms of the walls.", yaw: 0, pitch: -55 },
];

export interface TourSceneView {
  roomName: string;
  panoramaUrl: string;
  thumbnailUrl: string;
  initialYaw: number;
  initialPitch: number;
  initialHfov: number;
}

export interface TourHotspotView {
  sourceRoom: string;
  destinationRoom: string;
  pitch: number;
  yaw: number;
  label: string;
}

export interface VirtualTourView {
  status: "draft" | "published";
  scenes: TourSceneView[];
  hotspots: TourHotspotView[];
}

export function hasVirtualTour(tour: { scenes?: TourSceneView[] } | null | undefined) {
  return Array.isArray(tour?.scenes) && tour.scenes.length > 0;
}

export function sceneKey(roomName: string, index: number) {
  const slug = roomName.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `${slug || "room"}-${index}`;
}
