// i18n namespace "tenant" (owner: C6) — Filipino. Must have exactly the keys of ../en/tenant.ts.
import type en from "../en/tenant";

const messages: Record<keyof typeof en, string> = {
  "tenant.compare.limit": "Hanggang 2 listing lang ang maaaring paghambingin.",
  "tenant.compare.toggle": "Idagdag sa paghahambing",
  "tenant.compare.region": "Paghahambing ng mga listing",
  "tenant.compare.remove": "Alisin ang {title}",
  "tenant.compare.pickOne": "Pumili pa ng isang listing",
  "tenant.compare.clear": "I-clear",
  "tenant.compare.go": "Ihambing ang mga listing",
};

export default messages;
