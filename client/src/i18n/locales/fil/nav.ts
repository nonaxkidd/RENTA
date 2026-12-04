// i18n namespace "nav" (owner: C1) — Filipino. Must have exactly the keys of ../en/nav.ts.
import type en from "../en/nav";

const messages: Record<keyof typeof en, string> = {
  // Sidebar section labels
  "nav.section.general": "Pangkalahatan",
  "nav.section.rentals": "Mga paupahan",
  "nav.section.browseByType": "Ayon sa uri",
  "nav.section.account": "Account",
  "nav.section.properties": "Mga property",
  "nav.section.listingStatus": "Status ng listing",
  "nav.section.review": "Pagsusuri",
  "nav.section.manage": "Pamahalaan",
  "nav.section.insights": "Mga ulat at datos",
  "nav.section.administration": "Administrasyon",
  "nav.section.operations": "Mga operasyon",

  // Items
  "nav.dashboard": "Dashboard",
  "nav.systemOverview": "Kalagayan ng sistema",
  "nav.notifications": "Mga abiso",
  "nav.exploreRentals": "Maghanap ng paupahan",
  "nav.favorites": "Mga paborito",
  "nav.reservations": "Mga reserbasyon",
  "nav.recentlyViewed": "Kamakailang tiningnan",
  "nav.myListings": "Aking mga listing",
  "nav.ratings": "Mga rating at review",
  "nav.propertyVerification": "Beripikasyon ng property",
  "nav.verified": "Beripikado",
  "nav.pendingReview": "Naghihintay ng pagsusuri",
  "nav.available": "Bakante",
  "nav.occupied": "May nakatira",
  "nav.ownerVerification": "Beripikasyon ng may-ari",
  "nav.listingApprovals": "Pag-apruba ng listing",
  "nav.users": "Mga user",
  "nav.payments": "Mga bayad",
  "nav.supportRequests": "Mga kahilingan sa suporta",
  "nav.reports": "Mga ulat",
  "nav.auditLog": "Audit log",
  "nav.adminAccounts": "Mga admin account",
  "nav.securityCenter": "Sentro ng seguridad",
  "nav.platformSettings": "Mga setting ng platform",
  "nav.myProfile": "Aking profile",
  "nav.settings": "Mga setting",
  "nav.helpSupport": "Tulong at suporta",
  "nav.logout": "Mag-log out",

  // Role labels
  "nav.role.tenant": "Umuupa",
  "nav.role.owner": "May-ari",
  "nav.role.admin": "Administrator",
  "nav.role.superadmin": "Super admin",
};

export default messages;
