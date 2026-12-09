// i18n namespace "pwa" (owner: C9) — Filipino. Must have exactly the keys of ../en/pwa.ts.
import type en from "../en/pwa";

const messages: Record<keyof typeof en, string> = {
  // PwaUpdatePrompt
  "pwa.update.region": "Update ng app",
  "pwa.update.available": "May bagong bersyon ng {name}.",
  "pwa.update.reload": "I-reload",
  "pwa.update.reloading": "Nire-reload…",
  "pwa.update.later": "Mamaya na",
  "pwa.offlineReady": "Handa nang gamitin ang {name} kahit offline.",
  "pwa.dismiss": "Isara",

  // OfflineBanner
  "pwa.offline.title": "Offline ka — naka-save na data ang ipinapakita.",
  "pwa.offline.detail": "Hindi mase-save ang mga pagbabago hangga't hindi ka muling nakakonekta.",
  "pwa.online.back": "Online ka na ulit",

  // pushClient reasons (pushReasonKey)
  "pwa.push.reason.unsupported": "Hindi sinusuportahan ng browser na ito ang mga push notification.",
  "pwa.push.reason.ios_requires_install": "Sa iPhone at iPad, idagdag muna ang {name} sa Home Screen (Share → Add to Home Screen), saka i-on ang mga push notification sa na-install na app.",
  "pwa.push.reason.insecure": "Kailangan ng secure (HTTPS) na koneksyon para sa mga push notification.",
  "pwa.push.reason.no_service_worker": "Kailangan ng na-install na app o production build para sa mga push notification. Naka-off ang mga ito sa development mode.",
  "pwa.push.reason.denied": "Naka-block ang mga abiso para sa site na ito. Payagan ang mga ito sa site settings ng browser, saka subukan ulit.",
  "pwa.push.reason.dismissed": "Hindi naibigay ang pahintulot para sa mga abiso.",
  "pwa.push.reason.not_configured": "Hindi pa naka-set up ang mga push notification sa server na ito.",
  "pwa.push.reason.offline": "Offline ka. Kumonekta sa internet at subukan ulit.",
  "pwa.push.reason.failed": "Hindi ma-on ang mga push notification. Subukan ulit.",
};

export default messages;
