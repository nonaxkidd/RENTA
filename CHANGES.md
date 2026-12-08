# Changes for tasks 10–12 and the Step 0 check

## Step 0

Checked, not rebuilt.

- Route params: every controller that reads an id uses `requireObjectId` in `server/src/utils/params.ts`. `verificationController.ts` uses `routeParam` only for the `kind` string (`id` or `authority`), which is not an ObjectId.
- CORS: `server/src/server.ts` allows `CLIENT_ORIGIN` (comma-separated). Outside production it also allows localhost and private LAN origins. Order: helmet, CORS, PayMongo webhook with `express.raw`, `express.json` (1 MB), sanitize, routers, health, then the error handler.
- Rate limits are on register, login, verify-otp, resend-otp, forgot-password, verify-reset-code, and reset-password in `server/src/routes/authRoutes.ts`.
- The client reads `VITE_API_URL` in `client/src/services/api.ts`. Added `client/.env.example`. The PWA worker is off in dev (`client/vite.config.ts` `devOptions.enabled: false`) and `client/src/main.tsx` unregisters workers in dev.
- The webhook is registered before `express.json`. It now always verifies the PayMongo signature, even when checkout is in sandbox mode.

## Task 10

Shared tokens now include a spacing scale, a type scale, one shadow, and success, warning, danger, and muted colors in `client/src/index.css`. Shared pieces live in `client/src/components/ui/`: `Button`, `Field`, `Badge`, `Modal`, and `StateBlock`. `ConfirmDialog` uses the modal, so Escape, a focus trap, and the backdrop close it. Admin review and user dialogs also close on Escape.

Admin lists use `StateBlock` for loading, errors, and Retry. Owner listings and tenant Saved and History do too. Tenant and owner sidebar labels stay in the page and show from 900px up. Under 700px those sidebars become a horizontal bar. Browse no longer uses inline layout styles.

Receipts, refunds, and the notification list were left as they are because those features work. There is no viewing-requests screen. The Calapan map and the "Inside the room" label were not changed.

How to test: resize to 360px, 414px, 768px, and 1280px on the landing page, `/browse`, a listing, login, and each dashboard. The page itself should not scroll sideways. Open a confirm dialog and press Escape. On the owner dashboard, a failed listing load shows Retry. At 1000px the tenant and owner menus show their words.

Left undone: every old dashboard button was not restyled onto `Button`, and `Field` is not yet used by every form. The map height is still set on the map element.

## Task 11

See `SECURITY_AUDIT.md`. Direct fixes: patched mongoose, zod, body-parser, and proxy-addr; webhook signature; session invalidation on deactivate and archive; last administrator cannot be removed; login no longer logs the email address; registration rejects unknown body keys.

Not done: moving the JWT from `localStorage` to an httpOnly cookie.

## Task 12

Owner edit (`PUT /listings/:id`) and soft delete already exist on the owner dashboard. A confirmed reservation blocks removal. Barangay and pin updates still go through the Calapan checks. A normal edit of an approved listing stays public; a barangay change, a pin move over 1 km, or a price change over 50% sends it back to review.

New tests in `server/src/tests/api.test.ts`: reset without a verified code, listing price filter and sort, and an owner deciding someone else's reservation. `npm test` is already the server test script.

## How to test

1. From `server`: `npm test`.
2. From `client`: `node .\node_modules\typescript\bin\tsc -b --pretty false`.
3. From `server`: `npx tsc --noEmit`.
4. Forgot password on `/login`: the new-password step appears only after the code is accepted.
5. As an owner, edit a listing description (it stays approved) and move the pin to another barangay (it goes back to review). Remove a listing that has no paid reservation.
