export interface RoomPanorama {
  label: string;
  url: string;
}

export function hasRoomTour(panoramas: RoomPanorama[] | undefined | null) {
  return Array.isArray(panoramas) && panoramas.length > 0;
}
