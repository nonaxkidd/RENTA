// i18n namespace "pwa" (owner: C9). Every key starts with "pwa.".
// Add keys here and the same keys, translated, in ../fil/pwa.ts.
const messages = {
  // PwaUpdatePrompt
  "pwa.update.region": "App update",
  "pwa.update.available": "A new version of {name} is available.",
  "pwa.update.reload": "Reload",
  "pwa.update.reloading": "Reloading…",
  "pwa.update.later": "Later",
  "pwa.offlineReady": "{name} is ready to work offline.",
  "pwa.dismiss": "Dismiss",

  // OfflineBanner
  "pwa.offline.title": "You're offline — showing saved data.",
  "pwa.offline.detail": "Changes won't be saved until you reconnect.",
  "pwa.online.back": "Back online",

  // pushClient reasons (pushReasonKey)
  "pwa.push.reason.unsupported": "This browser doesn't support push notifications.",
  "pwa.push.reason.ios_requires_install": "On iPhone and iPad, add {name} to your Home Screen first (Share → Add to Home Screen), then turn on push notifications in the installed app.",
  "pwa.push.reason.insecure": "Push notifications need a secure (HTTPS) connection.",
  "pwa.push.reason.no_service_worker": "Push notifications need the installed app or a production build. They're off in development mode.",
  "pwa.push.reason.denied": "Notifications are blocked for this site. Allow them in your browser's site settings, then try again.",
  "pwa.push.reason.dismissed": "Notification permission wasn't granted.",
  "pwa.push.reason.not_configured": "Push notifications aren't set up on this server yet.",
  "pwa.push.reason.offline": "You're offline. Connect to the internet and try again.",
  "pwa.push.reason.failed": "Push notifications couldn't be turned on. Try again.",
} as const;

export default messages;
