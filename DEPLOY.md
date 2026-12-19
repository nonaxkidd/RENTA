# Deploying RENTA

RENTA goes online as three pieces:

| Piece | Where | What it is |
| --- | --- | --- |
| Database | MongoDB Atlas | All data, including uploaded photos and owner documents (GridFS) |
| API | Render (Docker) | `server/`: Express API, plus Python + OpenCV for "Stitch room" |
| Website | Vercel **or** Cloudflare Pages | `client/`: the React app, built to static files |

The website calls the API on its own address (for example `https://renta-api.onrender.com/api/v1`).
Photos, panoramas and avatars load from the API too.

Do the steps in order: each one gives you a value the next one needs.

---

## 0. Before you start

- The code must be on GitHub. Render, Vercel and Cloudflare all deploy from the repository.
  Commit your work and push when you are ready (`server/assets/` stays out of git).
- Accounts: MongoDB Atlas, Render, and Vercel or Cloudflare.
- Never commit real secrets. Every secret below goes into the hosting dashboards only.

Keep a private note (a password manager is best) with these values as you collect them:

```
MONGODB_URI=
DOCUMENT_ENCRYPTION_KEY=
API_URL=          (from step 3)
CLIENT_URL=       (from step 4)
```

---

## 1. Database: MongoDB Atlas

1. Create a cluster. The free **M0** tier is enough to start; pick **AWS / Singapore (ap-southeast-1)**
   so it sits next to the API.
2. **Database Access** → add a user with a long generated password and the "Read and write to any database" role.
3. **Network Access** → add the API's outbound addresses. Render lists them on the service page under
   **Connect → Outbound** once the service exists (step 3). Until then you can add `0.0.0.0/0`;
   replace it with Render's addresses afterwards.
4. **Connect → Drivers** → copy the connection string and add the database name `renta` before the `?`:

   ```
   mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/renta?retryWrites=true&w=majority
   ```

   That is `MONGODB_URI`.

Note: the free tier holds 512 MB. Uploaded photos and documents are stored in the database, so a busy
site will need a paid tier later.

---

## 2. Secrets you generate yourself

Run these on your computer (PowerShell, in the `server` folder):

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

That output is `DOCUMENT_ENCRYPTION_KEY`. It encrypts owner ID documents. **Never change or lose it**:
documents saved with one key cannot be opened with another.

For push notifications (optional), print a key pair:

```powershell
npm run vapid:generate
```

Gives `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`. `VAPID_SUBJECT` is `mailto:` plus an address you read.

Email (sign-up and password-reset codes), one of:

- **Brevo** (needed on Render's free plan, which blocks mail ports; free for 300 emails a day): sign up at
  brevo.com, verify your sender address under **Senders**, then create a key under **SMTP & API → API keys**.
  That gives `BREVO_API_KEY` and `BREVO_SENDER_EMAIL`.
- **Gmail** (paid Render plan or local): turn on 2-Step Verification on the Gmail account, then create an
  **App Password** at myaccount.google.com → Security → App passwords. That gives `GMAIL_USER` and `GMAIL_APP_PASSWORD`.

When both are set, Brevo is used.

Payments: from dashboard.paymongo.com → Developers, copy the secret key (`sk_test_…` while testing,
`sk_live_…` when you go live). The webhook secret comes in step 5.

---

## 3. API: Render

1. Render → **New → Blueprint** → choose the RENTA repository. Render reads `render.yaml` at the root.
2. It asks for every value marked `sync: false`:

   | Variable | Value |
   | --- | --- |
   | `MONGODB_URI` | from step 1 |
   | `CLIENT_ORIGIN` | for now `https://example.com`; you set the real website address in step 5 |
   | `DOCUMENT_ENCRYPTION_KEY` | from step 2 |
   | `BREVO_API_KEY`, `BREVO_SENDER_EMAIL` or `GMAIL_USER`, `GMAIL_APP_PASSWORD` | from step 2 (one pair) |
   | `PAYMONGO_SECRET_KEY` | from step 2 |
   | `PAYMONGO_WEBHOOK_SECRET` | leave empty for now; step 5 |
   | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | from step 2, or leave empty to keep push off |

   Render generates `JWT_SECRET` itself. `NODE_ENV`, `TRUST_PROXY`, `FILE_STORAGE` and `PAYMENT_PROVIDER`
   are already set in `render.yaml`.
3. Plan: `render.yaml` asks for **Starter**. The **Free** plan sleeps after 15 idle minutes (the first
   visit then waits about a minute), has too little memory for panorama stitching, and blocks outgoing
   mail ports, so sign-up codes would not be emailed. Change `plan:` in `render.yaml` if you still want it.
4. Wait for the first deploy, then open `https://YOUR-API.onrender.com/api/v1/health`. It should say
   `"status": "ok"` and `"database": "connected"`. If not, check **Logs**: the server prints why it refused
   to start (missing `DOCUMENT_ENCRYPTION_KEY`, short `JWT_SECRET`, sandbox payments, or a database error,
   usually Atlas Network Access).
5. Your API address is `https://YOUR-API.onrender.com`. Add Render's outbound addresses to Atlas
   (step 1.3) and remove `0.0.0.0/0`.

### Free plan, without a card

Render asks for a card before it creates a Blueprint. A single free web service can be made by hand instead:

1. **New → Web Service** → the RENTA repository, branch `main`.
2. **Language** `Docker`, **Root Directory** `server`, **Dockerfile Path** `./Dockerfile`, **Instance Type** Free.
3. **Advanced → Health Check Path** `/api/v1/health`.
4. Environment variables: the table above, plus the values `render.yaml` would have set:
   `FILE_STORAGE=mongo`, `TRUST_PROXY=1`, `PAYMENT_PROVIDER=paymongo`. Use **Generate** for `JWT_SECRET`.
   Use the `BREVO_*` keys for email; Gmail cannot send from the free plan.

The free service sleeps after 15 idle minutes (the next visit waits about a minute) and has 512 MB of
memory, so "Stitch room" may fail on large photo sets.

### First super admin

The live database starts empty. Create the super admin from your computer against Atlas
(PowerShell, in `server`):

```powershell
$env:MONGODB_URI = "<the Atlas connection string>"
npm run create:superadmin
Remove-Item Env:MONGODB_URI
```

It asks for the details and the password (hidden). Admins and everything else are then created inside the app.

Do **not** run `seed`, `seed:admin`, `seed:demo` or `seed:listings` against the live database. Their
passwords are published in the README, and `seed:listings` deletes every listing. They are for local demos.

---

## 4. Website: Vercel or Cloudflare Pages

Either works. Both read the build setting from the repository.

### Vercel

1. **Add New → Project** → import the repository.
2. **Root Directory**: `client`. Vercel then reads `client/vercel.json` (Vite build, `dist` output,
   app routes such as `/tenant` served by `index.html`, cache headers).
3. **Environment Variables**: `VITE_API_URL` = `https://YOUR-API.onrender.com/api/v1`
4. Deploy. Your website address is `https://YOUR-PROJECT.vercel.app` (or your own domain).

### Cloudflare Pages

1. **Workers & Pages → Create → Pages → Connect to Git** → choose the repository.
2. Build settings: Framework preset **Vite** (or **None**), **Root directory** `client`,
   **Build command** `npm run build`, **Build output directory** `dist`.
3. **Environment variables**: `VITE_API_URL` = `https://YOUR-API.onrender.com/api/v1`, and
   `NODE_VERSION` = `22`.
4. Deploy. Your website address is `https://YOUR-PROJECT.pages.dev` (or your own domain).
   Cloudflare serves `index.html` for app routes by itself; `client/public/_headers` sets caching.

`VITE_API_URL` is baked in when the site is built. If the API address changes, change it and redeploy the website.

---

## 5. Connect the two

1. Render → the API → **Environment** → set `CLIENT_ORIGIN` to the website address from step 4, with no
   trailing slash, for example `https://renta.vercel.app`. List several with commas
   (for example your own domain and the `.vercel.app` address). Save; Render redeploys.
   Until this matches, the browser blocks every API call (a CORS error in the console).
2. PayMongo → Developers → **Webhooks** → add `https://YOUR-API.onrender.com/api/v1/payments/webhook`
   with the payment events. Copy its secret into `PAYMONGO_WEBHOOK_SECRET` on Render.

---

## 6. Check it

- Open the website signed out: listings and the map load, photos show.
- Register a tenant: the code arrives by email.
- Sign in as the super admin; create an admin; as an owner, upload documents and a listing with photos.
- Redeploy the API once, then check that the photos are still there (they live in MongoDB, not on Render's disk).
- Try "Stitch room" on a listing with 10 guided photos.
- On a phone: install the app from the browser menu and turn on push notifications in Settings.

---

## Good to know

- **Updates**: pushing to the GitHub branch redeploys the API and the website automatically.
- **Uploads** are limited by Platform settings in the super admin dashboard. Render accepts large
  requests, so `UPLOAD_HARD_CAP_MB` is not needed there.
- **Inactivity sweep**: the server has a maintenance job (`runMaintenanceOnce`), but nothing schedules
  it yet. The in-process timer is a placeholder and the `/internal/cron/maintenance` route is not
  mounted in `server.ts`. Nothing breaks without it.
- **Logs** are in Render → the API → Logs. Server errors are logged there; users only see "Server error".
