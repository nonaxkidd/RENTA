/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />
/// <reference types="vite-plugin-pwa/react" />

/** client/package.json "version", injected by vite.config.ts `define`. */
declare const __APP_VERSION__: string;
/** ISO timestamp of the production build, injected by vite.config.ts `define`. */
declare const __BUILD_TIME__: string;
