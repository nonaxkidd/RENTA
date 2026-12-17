// i18n namespace "audit" (owner: C3) — Filipino. Must have exactly the keys of ../en/audit.ts.
import type en from "../en/audit";

const messages: Record<keyof typeof en, string> = {
  "audit.systemActor": "System",
  "audit.severity.info": "Impormasyon",
  "audit.severity.warning": "Babala",
  "audit.severity.critical": "Kritikal",
};

export default messages;
