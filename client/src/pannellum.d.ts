interface PannellumApi {
  viewer: (container: HTMLElement, config: Record<string, unknown>) => {
    destroy: () => void;
    resize: () => void;
    loadScene: (id: string, pitch?: number | null, yaw?: number | null, hfov?: number | null) => void;
  };
}

interface Window {
  pannellum?: PannellumApi;
}

declare module "pannellum/build/pannellum.js";
