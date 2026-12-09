// Filipino dictionary: every namespace merged into one flat key → text map.
// Each namespace file must have exactly the keys of its English counterpart.
import type { MessageKey, Namespace } from "../en";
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
export const filNamespaces: Record<Namespace, Readonly<Record<string, string>>> = {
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
};

const fil: Record<MessageKey, string> = {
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
};

export default fil;
