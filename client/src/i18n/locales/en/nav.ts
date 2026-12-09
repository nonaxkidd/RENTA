// i18n namespace "nav" (owner: C1). Every key starts with "nav.".
// Dashboard navigation labels (SPEC §6.2 / §12). Dashboards only use these keys.
// Add keys here and the same keys, translated, in ../fil/nav.ts.
const messages = {
  // Sidebar section labels (shown in small caps by the shell)
  "nav.section.general": "General",
  "nav.section.rentals": "Rentals",
  "nav.section.browseByType": "Browse by type",
  "nav.section.account": "Account",
  "nav.section.properties": "Properties",
  "nav.section.listingStatus": "Listing status",
  "nav.section.review": "Review",
  "nav.section.manage": "Manage",
  "nav.section.insights": "Insights",
  "nav.section.administration": "Administration",
  "nav.section.operations": "Operations",

  // Items
  "nav.dashboard": "Dashboard",
  "nav.systemOverview": "System overview",
  "nav.notifications": "Notifications",
  "nav.exploreRentals": "Explore rentals",
  "nav.favorites": "Favorites",
  "nav.reservations": "Reservations",
  "nav.recentlyViewed": "Recently viewed",
  "nav.myListings": "My listings",
  "nav.ratings": "Ratings & reviews",
  "nav.propertyVerification": "Property verification",
  "nav.verified": "Verified",
  "nav.pendingReview": "Pending review",
  "nav.available": "Available",
  "nav.occupied": "Occupied",
  "nav.ownerVerification": "Owner verification",
  "nav.listingApprovals": "Listing approvals",
  "nav.users": "Users",
  "nav.payments": "Payments",
  "nav.supportRequests": "Support requests",
  "nav.reports": "Reports",
  "nav.auditLog": "Audit log",
  "nav.adminAccounts": "Admin accounts",
  "nav.securityCenter": "Security center",
  "nav.platformSettings": "Platform settings",
  "nav.myProfile": "My profile",
  "nav.settings": "Settings",
  "nav.helpSupport": "Help & support",
  "nav.logout": "Log out",

  // Role labels (sidebar profile block)
  "nav.role.tenant": "Tenant",
  "nav.role.owner": "Owner",
  "nav.role.admin": "Administrator",
  "nav.role.superadmin": "Super admin",
} as const;

export default messages;
