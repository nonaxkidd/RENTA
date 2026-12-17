# RENTA

Long-term rental listings for Calapan City. The React app is in `client`. The API is in `server`.

To put the site online, follow [DEPLOY.md](DEPLOY.md).

## Gmail App Password setup

OTP email uses Nodemailer and a Gmail App Password. This is not your normal Gmail password.

1. Open the Google Account that will send the codes: https://myaccount.google.com/
2. Go to **Security**.
3. Turn on **2-Step Verification** if it is off. App passwords stay hidden until this is on.
4. Search the account page for **App passwords**, or open https://myaccount.google.com/apppasswords
5. Name the password `RENTA` and click **Create**.
6. Copy the 16-character password Google shows. Spaces in the display can be removed.
7. In `server/.env` set:
   - `GMAIL_USER` to that Gmail address
   - `GMAIL_APP_PASSWORD` to the 16-character app password
8. Restart the API.
9. For local testing without sending mail, you may set `OTP_LOG_CODE=true`. The code is printed in the API console only when `NODE_ENV` is not `production`.
10. Production refuses to start when `OTP_LOG_CODE=true`, when `DOCUMENT_ENCRYPTION_KEY` is empty, or when `PAYMONGO_MOCK=true`.

## Local demo accounts

`npm run seed:demo` (or `npx tsx src/scripts/seedLocalUsers.ts`), run from `server` against the local database, creates:

- admin@renta.local / Admin12345!
- owner@gmail.com / Owner12345!
- tenant@gmail.com / Tenant12345!

These accounts are for local demos only. Their passwords are public.

The seeds never create a super admin. Create your own with `npm run create:superadmin`. See [Super admin & roles](#super-admin--roles).

## Test checklist

- Register a tenant with a Gmail address and a phone that is `09XXXXXXXXX` or `+639XXXXXXXXX`. The same rules appear on Admin → Add user and Edit user. Admin and superadmin may use a non-Gmail address.
- Sign in, enter the 6-digit code, and use **Resend code** after the 60 second cooldown.
- Use **Forgot password**, enter the email, then the code, then a new password. An unknown email gets the same success message.
- Repeat login or register quickly and confirm the rate-limit message.
- Create a super admin with `npm run create:superadmin` and sign in with it. Add an admin. Deactivate and restore that admin. A normal admin cannot deactivate, archive, or change the role of an admin, a superadmin, or their own account. A super admin cannot change another super admin. The last active superadmin cannot be removed. Blocked attempts appear in the audit log.
- As an owner, upload an ID and proof of authority (JPEG, PNG, WEBP, or PDF, 5 MB). Confirm an admin can open the file before approval, and the audit log records the view. Approve the owner and confirm the files are gone. Create a listing with a photo file or a photo URL.
- On the landing page, search by title, barangay, and type. Open a listing and click Inside the room when that listing has indoor 360° photos.
- As a tenant, open **Reservations**, pay the down payment on the local mock page (`PAYMONGO_MOCK=true`), and print the receipt after it is confirmed. The listing stays Available until that payment is confirmed.
- As an admin, open **Payments**, filter by status, and mark a `needs_refund` payment refunded. The audit log records it.
- Leave the tenant and owner dashboards open and confirm reservations refresh about every 30 seconds. Notification bells show an unread count.

## First time after a pull

Use Node.js 20 or newer.

1. From `client`: `npm install`
2. From `server`: `npm install`
3. Copy `server/.env.example` to `server/.env` only if `server/.env` is not already there. The example uses MongoDB on port `27017`, prints OTP codes in the API console, and uses the sandbox payment page. If you use the in-memory database, change `MONGODB_URI` to `mongodb://127.0.0.1:27018/renta`.
4. Phone-tour stitching needs Python with OpenCV. From `server`: `python -m pip install -r requirements.txt`

Do not commit `server/.env`. It stays on your machine.

## Local MongoDB

The API does not use MongoDB Atlas. It connects with `MONGODB_URI`. If that variable is missing, it uses `mongodb://127.0.0.1:27017/renta`. A failed connection is logged and retried. The process stays up, and `GET /api/v1/health` reports `disconnected` until MongoDB is reachable.

Install MongoDB Community and start it, or run Docker:

```
docker run --name renta-mongo -p 27017:27017 -d mongo:7
```

The in-memory database is only for a demo on a machine with no MongoDB install. From `server`, run `npx tsx src/scripts/localMongo.ts` and point `MONGODB_URI` at `mongodb://127.0.0.1:27018/renta`. Closing that process deletes the data.

## Start everything

Use three terminals. Keep the first one open when you are using the in-memory database. A normal MongoDB install or the Docker command above does not need that terminal.

1. Database. Either start the installed MongoDB / Docker container on port 27017, or from `server` run:
   `npx tsx src/scripts/localMongo.ts`
   Wait until it prints `LOCAL_MONGO_READY`. That URI is `mongodb://127.0.0.1:27018/renta`.
2. Seed, from `server`:
   `npm run seed:demo`
   This creates the demo accounts if they are missing, about 12 approved listings with local placeholder photos, one pending owner with documents, one disapproved listing, one reservation in each status, and a few notifications. Running it again does not duplicate those rows. It does not create a super admin.
   Every seed script refuses to run unless `MONGODB_URI` points to `localhost` or `127.0.0.1`.
3. Super admin, from `server`:
   `npm run create:superadmin`
   Answer the prompts. The password needs at least 12 characters with letters and numbers. Run it again whenever the local database starts empty.
4. API, from `server`:
   `npm run dev`
   It listens on http://localhost:5000.
5. Client, from `client`:
   `npm run dev`
   The first start creates a local certificate in `client/certs`. That folder is not committed.
   Open https://localhost:5173. The browser warns that the certificate is not trusted. Continue anyway. This is a local development certificate, and the camera on a phone only works on this https address.

## Open the site on a phone

The phone and the computer must be on the same network. Ethernet on the computer is fine when the phone is on that router's Wi-Fi.

1. Start Mongo, the API, and the client as above. Leave all three running.
2. In the client terminal, use the line that starts with `Network:`. It looks like `https://192.168.1.20:5173/`. If several lines appear, use the address that matches the phone's network. An address starting with `192.168.56` is usually a virtual machine and the phone cannot use it.
3. On the phone, open that https address. Do not type `http://`, and do not use `localhost`. `localhost` on the phone is the phone itself.
4. Accept the certificate warning:
   - iPhone Safari: tap **Show Details**, then **visit this website**.
   - Android Chrome: tap **Advanced**, then **Proceed**.
5. If Windows asks whether to allow Node through the firewall, allow it on private networks.
6. Sign in again. The https address is a separate site from http, so an older login is not kept.
7. The camera is only available after the certificate warning is accepted. From an owner account, open a listing's **Phone tour**, then **Capture with phone**, and allow camera access.

A partial room still stitches. The part that was not photographed stays dark. Photos still need to overlap, or there is nothing to join. Tenants see a tour only after it is published.

Demo sign-in, local only:

- tenant@gmail.com / Tenant12345!
- owner@gmail.com / Owner12345!
- admin@renta.local / Admin12345!
- Pending owner: demo.pending.owner@gmail.com / Owner12345!
- Super admin: the account you created with `npm run create:superadmin`

## Demo script

Tenant

1. Open https://localhost:5173 and choose Sign in.
2. Sign in as tenant@gmail.com.
3. On Discover, type `Ilaya` in the search box. The matches come from the API, not a sample list.
4. Open a demo listing that is still available.
5. Choose a future move-in date and send a reservation request.
6. Open Reservations. When the status is waiting for payment, start the down payment and confirm it on the mock pay page.
7. Return to the listing. After the payment is confirmed, leave a star rating and a short comment.

Owner

1. Sign out and sign in as owner@gmail.com.
2. Open the owner dashboard and add a listing: barangay from the dropdown, pin inside Calapan, and a photo file.
3. Open reservation requests and approve the earliest one. The tenant then owes one month of rent, using the price at the moment you approve.
4. Edit the title or description of an approved listing. It goes back to pending review and the admins get a notification.
5. Remove a listing that still has a queued or unpaid reservation. Those reservations and pending payments are cancelled, and the tenant is notified.

Admin

1. Sign in as admin@renta.local.
2. Open the pending owner `demo.pending.owner@gmail.com` and view the submitted ID and proof of authority.
3. Approve or disapprove a listing. The disapproved demo listing already has a review note and does not appear on the public page.
4. Open Payments and filter by status.
5. Try to add a user with the admin role, or change a tenant into an admin. Both are refused.

Superadmin

1. Sign in with the super admin you created with `npm run create:superadmin`.
2. Open **Admin accounts** and add an admin. A normal admin cannot do this.
3. Deactivate that admin, then restore the account.
4. RENTA uses one root Super Admin. The root account cannot be created from the public registration page or from an Admin dashboard. It is provisioned through the server-console bootstrap command. Admins cannot manage staff accounts, and the root Super Admin cannot be edited or deactivated through another account's controls.
5. Open **Platform settings**, change a value, and find the change in the **Audit log**.

## Super admin & roles

- No super admin is built into the code or the seeds. Create the first one from `server` with `npm run create:superadmin`. It asks for the name, email, mobile number, and password. The password is typed hidden, twice.
- The command writes to the database in `MONGODB_URI`. An environment variable wins over `server/.env`. It prints the database host, never the credentials, and asks you to confirm before it writes.
- For a deploy without a terminal, set `SUPERADMIN_EMAIL`, `SUPERADMIN_FIRST_NAME`, `SUPERADMIN_LAST_NAME`, `SUPERADMIN_PHONE`, and `SUPERADMIN_PASSWORD`, run the same command, then remove them. The command never reads details from arguments.
- The command refuses to run if a non-archived Super Admin already exists. RENTA intentionally has one root Super Admin; the application does not expose an endpoint or dashboard action to create, promote, demote, deactivate, or archive another Super Admin.
- Only the root Super Admin creates and manages Admin accounts. It can edit administrator details and permissions, deactivate, reactivate, archive, restore, reset passwords, require password changes, and force sign-out.
- If the existing database already contains a legacy Super Admin account, do not create a second account or use a public demo credential. Confirm which account is the intended root account before changing the database.
- Admins manage tenants and owners. They cannot create or change admin or super admin accounts, apart from their own profile and password. Their user list shows tenants and owners only.
- Admin permissions: `owners.verify`, `listings.review`, `users.manage`, `payments.manage`, `reports.view`, `support.manage`. An admin without a saved list keeps all of them. Only super admins read the audit log.
- Accounts that an admin creates must change their password at the first sign-in. Turn this off in **Platform settings → Security**.
- Critical actions ask for confirmation, some also ask for your password, and each one is written to the audit log with a severity.

## Settings & preferences

- Open **Settings** from the account menu or the sidebar. The sections depend on the role.
- **Account**: name, mobile number, photo, email change with a code sent to the new address, password, and account data export.
- **Appearance**: light, dark, or the device setting.
- **Language and region**: English or Filipino, time zone, date format, and time format.
- **Location**: default barangay and distance unit. Sorting by distance uses the device location only when you turn it on, and the location never leaves the browser.
- **Notifications**: choose in-app, email, and push, then the categories. Account security notices always arrive. Email needs the Gmail settings. Push needs the VAPID keys from `npm run vapid:generate` and the browser's permission.
- **Privacy and security**: active sessions, sign out other devices, recent sign-in history, a JSON download of your data, and requests to deactivate or delete the account. Account deactivation/deletion requests require administrator review and do not immediately change account status.
- **Accessibility**: reduced motion, font size, compact density, stronger focus outlines, and optional keyboard shortcuts.
- Preferences are saved to your account on the server, so they follow you to another device. The browser keeps a copy in `renta_prefs` only so the page does not flash before the server answers.
- Super admins also get **Platform settings**: branding, reservations, upload limits, listing and document checks, account inactivity, notifications with a site-wide announcement, and security. Security and inactivity changes ask for your password. Every change is written to the audit log.

## Security notes

- **Legacy Super Admin records.** Older local databases or manual test data may contain Super Admin records created before the single-root policy. Do not use public demo credentials. Inspect the database and confirm the intended root account before migration; the current bootstrap command deliberately refuses to create a second non-archived Super Admin.
- Seed scripts run only against `localhost` or `127.0.0.1`. `--allow-remote` (for example `npm run seed:demo -- --allow-remote`) overrides that after a loud warning. Seeds never create a super admin, and the demo passwords above are public.
- `npm run create:superadmin` never takes details as arguments. Remove the `SUPERADMIN_*` values after a headless run.
- Owner ID and proof-of-authority files are deleted when the owner is approved. Nobody can open them after that.
- Only super admins can read the audit log.
- Never commit `server/.env`.

## Deploy

[DEPLOY.md](DEPLOY.md) covers the API on Render (`render.yaml`, `server/Dockerfile`), the website on Vercel or Cloudflare Pages (`client/vercel.json`, `client/public/_headers`), MongoDB Atlas, every environment variable, and creating the first super admin against Atlas from a laptop.

## Troubleshooting

- Atlas IP: a cloud `MONGODB_URI` fails until your current IP is allowed in the Atlas network access list. For a local demo, use the `27018` memory server instead.
- DNS: home networks sometimes block MongoDB SRV lookups. The API already asks `8.8.8.8` and `1.1.1.1`. If a `mongodb+srv` URI still fails, use the local server.
- Stale service worker: if the site shows an old page, open DevTools, Application, Service Workers, unregister it, then hard-refresh https://localhost:5173.
- Phone cannot open the page: use the `Network:` https address from the client terminal, not `localhost` and not `http://`. The phone must be on the same network. Accept the certificate warning. If Safari says the network connection was lost, stop the client and start `npm run dev` again so it uses the HTTP/1.1 dev server.
- Phone camera stays on "Opening the camera": the page is still on `http://`, or the certificate warning was not accepted. Open the https Network address and allow camera access when the browser asks.
- Gmail app password: OTP mail needs `GMAIL_USER` and a Google App Password in `server/.env`, not the normal Gmail password. See the setup steps above. Local testing can set `OTP_LOG_CODE=true` and read the code in the API console.
- PayMongo test keys: real checkout needs `PAYMONGO_SECRET_KEY` and `PAYMONGO_WEBHOOK_SECRET` from the PayMongo test dashboard. For the demo, set `PAYMONGO_MOCK=true` and use the local Pay page. Production refuses to start with the mock turned on.
- Data lost when localMongo stops: the database on port `27018` lives only in that process. Stop it and the listings, users, and payments are gone. Start it again, run `npm run seed:demo`, then `npm run create:superadmin`.
- Seed says `Refused. MONGODB_URI points to ...`: the seed scripts only write to a local database. Point `MONGODB_URI` at `127.0.0.1`, or read the security notes before you use `--allow-remote`.
- `create:superadmin` says there is no terminal for the prompts: Git Bash's default window hides the terminal from Node. Use PowerShell, cmd, or Windows Terminal, or set the `SUPERADMIN_*` values.
- `create:superadmin` refuses because an active super admin exists: sign in as that super admin and add one from **Admin accounts**. Use `--recovery` only when nobody can sign in.
