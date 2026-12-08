# RENTA

Long-term rental listings for Calapan City. The React app is in `client`. The API is in `server`.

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

After `server/src/scripts/seedLocalUsers.ts` against the local database:

- superadmin@renta.local / SuperAdmin12345!
- admin@renta.local / Admin12345!
- owner@gmail.com / Owner12345!
- tenant@gmail.com / Tenant12345!

These accounts are for local demos only.

## Test checklist

- Register a tenant with a Gmail address and a phone that is `09XXXXXXXXX` or `+639XXXXXXXXX`. The same rules appear on Admin → Add user and Edit user. Admin and superadmin may use a non-Gmail address.
- Sign in, enter the 6-digit code, and use **Resend code** after the 60 second cooldown.
- Use **Forgot password**, enter the email, then the code, then a new password. An unknown email gets the same success message.
- Repeat login or register quickly and confirm the rate-limit message.
- Sign in as superadmin. Add an admin. Deactivate and restore an admin. A normal admin cannot deactivate, archive, or change the role of an admin, a superadmin, or their own account. The last active superadmin cannot be removed. Blocked attempts appear in the audit log.
- As an owner, upload an ID and proof of authority (JPEG, PNG, WEBP, or PDF, 5 MB). Confirm an admin can open the file and the audit log records the view. Create a listing with a photo file or a photo URL.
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
   This creates the demo accounts if they are missing, about 12 approved listings with local placeholder photos, one pending owner with documents, one disapproved listing, one reservation in each status, and a few notifications. Running it again does not duplicate those rows.
3. API, from `server`:
   `npm run dev`
   It listens on http://localhost:5000.
4. Client, from `client`:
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
- superadmin@renta.local / SuperAdmin12345!
- Pending owner: demo.pending.owner@gmail.com / Owner12345!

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

1. Sign in as superadmin@renta.local.
2. Add a user with the admin role. A normal admin cannot do this.
3. Deactivate that admin, then restore the account.
4. A normal admin still cannot deactivate this superadmin. The last active superadmin cannot be deactivated, archived, or moved to another role.

## Troubleshooting

- Atlas IP: a cloud `MONGODB_URI` fails until your current IP is allowed in the Atlas network access list. For a local demo, use the `27018` memory server instead.
- DNS: home networks sometimes block MongoDB SRV lookups. The API already asks `8.8.8.8` and `1.1.1.1`. If a `mongodb+srv` URI still fails, use the local server.
- Stale service worker: if the site shows an old page, open DevTools, Application, Service Workers, unregister it, then hard-refresh https://localhost:5173.
- Phone cannot open the page: use the `Network:` https address from the client terminal, not `localhost` and not `http://`. The phone must be on the same network. Accept the certificate warning. If Safari says the network connection was lost, stop the client and start `npm run dev` again so it uses the HTTP/1.1 dev server.
- Phone camera stays on "Opening the camera": the page is still on `http://`, or the certificate warning was not accepted. Open the https Network address and allow camera access when the browser asks.
- Gmail app password: OTP mail needs `GMAIL_USER` and a Google App Password in `server/.env`, not the normal Gmail password. See the setup steps above. Local testing can set `OTP_LOG_CODE=true` and read the code in the API console.
- PayMongo test keys: real checkout needs `PAYMONGO_SECRET_KEY` and `PAYMONGO_WEBHOOK_SECRET` from the PayMongo test dashboard. For the demo, set `PAYMONGO_MOCK=true` and use the local Pay page. Production refuses to start with the mock turned on.
- Data lost when localMongo stops: the database on port `27018` lives only in that process. Stop it and the listings, users, and payments are gone. Start it again and run `npm run seed:demo`.
