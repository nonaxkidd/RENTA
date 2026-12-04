// English dictionary: every namespace merged into one flat key → text map.
import admin from "./admin";
import audit from "./audit";
import auth from "./auth";
import common from "./common";
import help from "./help";
import legal from "./legal";
import nav from "./nav";
import notifications from "./notifications";
import owner from "./owner";
import profile from "./profile";
import pwa from "./pwa";
import publicMessages from "./public";
import settings from "./settings";
import shell from "./shell";
import superadmin from "./superadmin";
import tenant from "./tenant";

/** Namespaces by name (used by the dictionary self-check). */
export const enNamespaces = {
  common,
  shell,
  nav,
  auth,
  notifications,
  pwa,
  settings,
  profile,
  help,
  legal,
  superadmin,
  audit,
  admin,
  owner,
  tenant,
  public: publicMessages,
} as const;

const en = {
  ...common,
  ...shell,
  ...nav,
  ...auth,
  ...notifications,
  ...pwa,
  ...settings,
  ...profile,
  ...help,
  ...legal,
  ...superadmin,
  ...audit,
  ...admin,
  ...owner,
  ...tenant,
  ...publicMessages,
} as const;

export type MessageKey = keyof typeof en;
export type Namespace = keyof typeof enNamespaces;

export default en;
