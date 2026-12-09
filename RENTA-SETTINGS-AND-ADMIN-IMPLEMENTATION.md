# RENTA settings, PWA, and administration implementation

## Role hierarchy

- Tenant and Owner use their existing role-specific dashboards, with a shared Settings experience.
- Admin handles day-to-day tenant/owner account actions, listing review, and owner-document verification.
- Super Admin has a separate dashboard for system overview, administrator accounts, audit logs, security monitoring, and platform settings.
- RENTA provisions one root Super Admin through the server-console bootstrap command. The application does not provide a UI or API for creating, promoting, deactivating, archiving, or stepping down another Super Admin.
- Only Super Admin can create and manage Admin accounts. Admin account records are not exposed through the ordinary Admin user-management list.

To bootstrap the root account, run the existing `create:superadmin` script from `server` and follow its prompts, or use the documented `SUPERADMIN_*` environment variables. The script refuses to create a second non-archived root account.

## User settings

The shared Settings page is connected to the authenticated `/api/v1/me/preferences` API and MongoDB preferences model. It supports:

- Profile details and profile photo upload
- Verified email-address change using a code sent to the new address
- Password change
- Light, dark, and system theme
- English and Filipino interface language
- Region, time zone, date format, and time format
- Preferred Calapan City barangay and location permission preference
- In-app, email, and push notification channels plus notification categories
- Text size, display density, reduced motion, and enhanced keyboard focus
- Active session listing, individual sign-out, and sign-out of other devices
- Recent sign-in history
- Data export, support requests, and account deactivation/deletion requests (administrator-reviewed)
- PWA installation and connection status

The email and push controls are disabled when the Super Admin has disabled those platform channels or the required server configuration is unavailable. Essential account-security and account-status notifications remain in-app.

## Super Admin dashboard

- Overview: system-wide user, listing, reservation, and admin activity summaries
- Admin accounts: create Admin accounts, edit permissions, deactivate/reactivate, archive/restore, reset passwords, require password changes, and force sign-out
- Audit logs: search and filter system-wide activity
- Security center: inspect login events, active sessions, and suspicious activity; end sessions
- Platform settings: branding, reservation policy, upload limits, listing verification, document verification, inactivity/session policy, notifications, and security policy

Admins can inspect their own audit history from the Admin dashboard. They cannot browse other administrators' or Super Admin's activity records.

## Account edit behavior

The Admin user editor stages profile, role, password, and account-status changes in one form. Deactivation, reactivation, archive, and restore are submitted together only after the user confirms and saves the form. Deactivation/archive require a reason. Critical staff/password changes require the acting administrator's password.

## Verification and ratings

- Approved owner verification documents are purged from active storage and the Admin document endpoint refuses access after approval.
- Rejected owners remain eligible to submit verification documents again when the configured resubmission policy allows it.
- Disapproving a rental listing changes the listing's review state; it does not suspend or ban the property owner's account.
- Owners have a Ratings and Reviews view that groups tenant feedback by listing.

## PWA

The existing Workbox configuration continues to cache only public listing data, public settings, listing media, and map tiles. Authentication, preferences, private user data, reservations, payments, notifications, verification, and owner-only reviews are excluded from runtime caching. The app now includes an offline status banner, an update prompt, and an installation action in Settings.

## Validation performed on the uploaded project snapshot

- Client TypeScript project build (`tsc -b`): passed.
- Server TypeScript project build (`tsc --project tsconfig.json`): passed.
- ESLint on newly added/modified settings, PWA, notification, Super Admin, and account-editor files: passed, except pre-existing lint findings in the larger Tenant/Owner dashboard files.
- Vite production build and Vitest could not run in the Linux review environment because the uploaded `node_modules` folders do not contain the platform-specific Rolldown native binding. Reinstall dependencies on the target Windows machine, then rerun the production build and test suite.
