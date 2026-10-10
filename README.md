# Notes Platform

Notes Platform is a full-stack marketplace for study notes. One authorized seller
can publish PDF notes; buyers can browse the catalog, pay through Razorpay, and
download notes after the server confirms payment. Buyer and seller dashboards also
provide profile settings and customer support.

## Features

- Buyer and seller registration, login, logout, and password reset.
- A single seller account, enforced by a MongoDB unique index and a one-time
  registration code or an operator-only provisioning command.
- Seller dashboard for uploading PDFs, viewing orders and payments, editing a
  profile, and contacting support.
- Buyer dashboard with recently published notes, a notes catalog, Razorpay
  checkout, profile settings, and customer support.
- PDF uploads stored as private, authenticated Cloudinary assets. Downloads use
  short-lived links after seller ownership or completed-purchase checks.
- Server-created Razorpay orders, server-side signature and payment-status
  verification, and signed webhook handling.
- Dark mode preference stored in the browser.

## Technology

| Area | Technology |
| --- | --- |
| Frontend | React, React Router, Vite |
| API | Node.js, Express |
| Database | MongoDB, Mongoose |
| Authentication | Google Identity Services and password login; JWT in an `httpOnly` cookie, bcrypt password hashes |
| PDF storage | Cloudinary authenticated raw assets |
| Checkout | Razorpay Standard Checkout and Razorpay Node SDK |
| Email | Nodemailer with SMTP |

## Repository layout

```text
notes-platform/
├── backend/
│   ├── config/              # MongoDB, mail, and Razorpay configuration
│   ├── controllers/         # Auth, buyer, and seller request handlers
│   ├── middleware/          # Authentication and role checks
│   ├── model/               # User, note, order, payment, and support schemas
│   ├── routes/              # Auth, buyer, and seller API routes
│   ├── scripts/             # Operator utilities, including seller provisioning
│   ├── src/app.js           # Express app and webhook route
│   ├── server.js            # Loads environment and starts MongoDB/API
│   ├── .env.example         # Backend environment template
│   └── README.md            # Backend role and security notes
└── frontend/
    ├── src/api/             # Browser API clients
    ├── src/context/         # Session state
    ├── src/pages/            # Auth, buyer, and seller views
    └── vite.config.js       # Local `/api` proxy to the backend
```

## Requirements

- Node.js and npm versions supported by the installed Vite and backend packages.
- MongoDB, either local or hosted.
- A Cloudinary product environment for private PDF files.
- A Razorpay account for checkout. Use test credentials during development.
- An SMTP account if password-reset emails and support notifications should be
  delivered.

## Local setup

Install dependencies in both applications:

```sh
cd backend
npm install

cd ../frontend
npm install
```

Create the backend environment file from the template:

```sh
cd ..
cp backend/.env.example backend/.env
```

On Windows PowerShell, use `Copy-Item backend/.env.example backend/.env` instead
of `cp` if needed. Edit `backend/.env` and set the values described below. Never
commit this file.

Start the API and frontend in separate terminals:

```sh
cd backend
npm run dev
```

```sh
cd frontend
npm run dev
```

Vite serves the frontend at `http://localhost:5173` and proxies `/api` requests to
the backend at `http://localhost:3000`. The backend waits for MongoDB and creates
the required indexes before it starts listening.

## Environment variables

The full template is in [`backend/.env.example`](backend/.env.example). Keep
credentials in `backend/.env` locally and in the deployment platform's secret
store in production.

| Variable | Required | Purpose |
| --- | --- | --- |
| `PORT` | No | API port; defaults to `3000`. |
| `NODE_ENV` | Yes in production | Set to `production` so session cookies are marked `Secure`. |
| `MONGO_URI` | Yes | MongoDB connection string. |
| `JWT_SECRET` | Yes | Secret used to sign session tokens. Use a long random value. |
| `GOOGLE_CLIENT_ID` | For Google sign-in | Google OAuth 2.0 Web client ID. Configure the same value in the backend environment and Vite as `VITE_GOOGLE_CLIENT_ID`. |
| `CLIENT_ORIGIN` | Yes in production | Exact frontend origin allowed by CORS, such as `https://notes.example.com`. |
| `TRUST_PROXY_HOPS` | When behind a proxy | Number of trusted proxy hops. Set this to match the deployment topology. |
| `APP_URL` | Yes in production | Public frontend origin used in password-reset links. Production must use HTTPS. |
| `SELLER_EMAIL` | For Google seller signup | Verified Google email allowed to create or link the single seller account. Keep it in the backend environment. |
| `WHATSAPP_SUPPORT_PHONE` | For the support widget | Support number in international format with country code, such as `919876543210`. Exposed to the frontend through the public config endpoint. |
| `CLOUDINARY_CLOUD_NAME` | Yes for PDF storage | The Cloudinary product environment's **cloud name**. Use the identifier shown in Cloudinary, not the account or project display name. |
| `CLOUDINARY_API_KEY` | Yes for PDF storage | Cloudinary API key for the same product environment. |
| `CLOUDINARY_API_SECRET` | Yes for PDF storage | Cloudinary API secret. Never expose it to the browser. |
| `RAZORPAY_KEY_ID` | Yes for paid checkout | Razorpay key ID. The server returns this public identifier to Checkout. |
| `RAZORPAY_KEY_SECRET` | Yes for paid checkout | Razorpay key secret. Server-only; used to verify Checkout signatures and call Razorpay APIs. |
| `RAZORPAY_WEBHOOK_SECRET` | Yes for paid checkout | Secret configured for the Razorpay webhook endpoint. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | For email | SMTP server configuration for reset emails and support notifications. |
| `MAIL_FROM_NAME`, `MAIL_FROM_EMAIL` | No | Sender identity for email. Defaults are provided by the mailer. |
| `SUPPORT_EMAIL` | For support notifications | Destination for customer-service notifications. Tickets are saved even if notification email is unavailable. |

### Google sign-in setup

Create a Google OAuth 2.0 client with application type **Web application**. Add
`http://localhost:5173` and `https://notes-platform-five.vercel.app` as authorized
JavaScript origins (add any custom production domain too). Set its client ID as
`GOOGLE_CLIENT_ID` in Render and `VITE_GOOGLE_CLIENT_ID` in Vercel. Vite embeds
the `VITE_` value at build time, so redeploy the frontend after changing it.
The backend verifies Google's ID token and the verified email before it creates
or links an account. Google-created accounts get the buyer role, except for the
email configured as `SELLER_EMAIL`, which can receive the seller role if the
single seller account has not already been created.

### Cloudinary setup

Copy the cloud name, API key, and API secret from the same Cloudinary product
environment. The cloud name is a short identifier containing letters, numbers,
and hyphens; a display name with spaces (for example, `Notes Platform`) is not a
valid cloud name. PDFs are sent through the backend as authenticated raw assets,
with a 10 MB upload limit. The API secret must remain on the backend.

Some Cloudinary environments restrict PDF delivery by default. If uploads work
but PDF downloads are blocked, enable PDF delivery in that environment's security
settings. See Cloudinary's docs for [media access controls](https://cloudinary.com/documentation/control_access_to_media)
and [PDF delivery](https://cloudinary.com/documentation/ts_how_to_upload_manage_and_deliver_pdf_files).

### Razorpay setup

1. Generate Razorpay test-mode API credentials and set `RAZORPAY_KEY_ID` and
   `RAZORPAY_KEY_SECRET` in the backend environment.
2. Create a webhook in the Razorpay dashboard that points to
   `https://<your-api-domain>/api/webhooks/razorpay`. For local development, use
   a secure public tunnel so Razorpay can reach the API.
3. Set the webhook secret you configure in Razorpay as `RAZORPAY_WEBHOOK_SECRET`.
4. Subscribe the webhook to `payment.captured` and `payment.failed`. Also subscribe
   to `payment.authorized` when manual capture is enabled.
5. Test both successful and failed payments, and verify webhook delivery before
   switching to live credentials.

The API creates the Razorpay order from the note's database price; the browser
cannot submit or change the amount. Checkout's success response is verified on the
server and the payment is fetched from Razorpay. A note becomes downloadable only
after its payment is captured. Authorized payments are captured by the server.
Razorpay recommends creating orders server-side and verifying the returned
signature; see its [Standard Checkout integration guide](https://razorpay.com/docs/server-integration/python/test-app/).

The seller payments page reports gross captured payments. This app does not
initiate bank settlements or seller payouts; those are managed by the merchant in
Razorpay.

## Creating the one seller account

Only one seller can exist. Buyers can register with email and password or
Google. Set `SELLER_EMAIL` in the backend environment to the authorized seller's
email; that person signs up or signs in through Google using the same verified
address to receive the seller role. Password-based signup cannot create a seller
account, and a database partial unique index prevents a second seller account if
signups race.

### Operator provisioning

Set `SELLER_USERNAME` and `SELLER_PASSWORD` as temporary backend environment
secrets, with `SELLER_EMAIL` set to the authorized seller address, then run:

```sh
cd backend
npm run provision:seller
```

The provisioning command requires a password of at least 12 characters, hashes it
with bcrypt, refuses to overwrite an existing seller, and disconnects from
MongoDB when it finishes. Remove the temporary username and password values
afterward.

## Application flows

### Authentication and roles

- Buyer signup is open through email and password or Google. Only the verified
  Google identity matching `SELLER_EMAIL` can create the seller account; an
  operator can also provision that account with the script above.
- Passwords are bcrypt-hashed. Session JWTs are stored in an `httpOnly` cookie and
  are not returned in JSON.
- API authorization checks the user's current database role. A buyer cannot use
  seller routes, and a seller cannot use buyer routes.
- Password reset tokens are random, stored as hashes, expire after 15 minutes,
  and are sent by email when SMTP is configured.

### Seller

1. Create note metadata, including title, subject, description, and price.
2. Upload a PDF. The backend checks the file signature and size, then stores it in
   Cloudinary as an authenticated asset.
3. Uploaded notes are published in the buyer catalog.
4. Review pending and completed orders and payment records in the seller
   dashboard. Profile changes and support tickets are available under settings.

Notes with pending or completed orders cannot be deleted or have their PDFs
replaced, preserving buyer access to a purchased file.

### Buyer

1. Browse published PDFs in **Buy notes**. The buyer dashboard also shows the
   latest published notes.
2. Start checkout using Razorpay. Free notes are added as completed zero-value
   orders; paid notes require a captured Razorpay payment.
3. Download purchased PDFs using a short-lived Cloudinary URL. The backend checks
   the buyer's completed order before generating the URL.
4. Edit display name and username under settings, or send a customer-support
   ticket. Email changes require a verification flow and are not editable there.

## API overview

All API routes use the `/api` prefix. Buyer and seller API routes require a valid
session cookie and the matching role.

| Method | Route | Purpose |
| --- | --- | --- |
| `POST` | `/api/auth/register` | Create buyer or authorized seller account. |
| `POST` | `/api/auth/login` | Start a session. |
| `POST` | `/api/auth/logout` | Clear the session cookie. |
| `GET` | `/api/auth/me` | Return the current user profile. |
| `POST` | `/api/auth/forgot-password` | Request a password-reset email. |
| `POST` | `/api/auth/reset-password` | Reset password using a valid token. |
| `GET` | `/api/config/public` | Public frontend settings, including the WhatsApp support phone number. |
| `GET` | `/api/buyer/notes` | List published notes available to buyers. |
| `POST` | `/api/buyer/notes/:noteId/checkout` | Create or resume checkout for a note. |
| `POST` | `/api/buyer/checkout/verify` | Verify checkout and query Razorpay payment status. |
| `GET` | `/api/buyer/notes/:noteId/file` | Download after a completed purchase. |
| `GET` | `/api/buyer/orders` | List the current buyer's orders. |
| `PATCH` | `/api/buyer/profile` | Update buyer display name and username. |
| `POST` | `/api/buyer/support` | Submit a buyer support ticket. |
| `GET` | `/api/seller/dashboard` | Seller dashboard totals. |
| `GET`, `POST` | `/api/seller/notes` | List notes or create note metadata. |
| `PUT` | `/api/seller/notes/:noteId/file` | Upload a PDF for a seller-owned note. |
| `GET` | `/api/seller/notes/:noteId/file` | Download a seller-owned PDF. |
| `DELETE` | `/api/seller/notes/:noteId` | Delete a seller-owned note without active or completed orders. |
| `GET` | `/api/seller/orders` | List seller orders. |
| `GET` | `/api/seller/payments` | List seller payment totals and records. |
| `PATCH` | `/api/seller/profile` | Update seller display name and username. |
| `POST` | `/api/seller/support` | Submit a seller support ticket. |
| `POST` | `/api/webhooks/razorpay` | Verify Razorpay webhook signature and process events. |

## Security and operations

- Keep `.env`, API keys, webhook secrets, seller codes, and SMTP credentials out
  of source control and frontend variables.
- Production must use HTTPS. Set `NODE_ENV=production` so session cookies are
  marked `Secure`.
- Set `CLIENT_ORIGIN` to the exact deployed frontend origin. Configure
  `TRUST_PROXY_HOPS` accurately when running behind a reverse proxy or platform
  load balancer.
- Rate limits protect API requests, authentication, uploads, checkout, payment
  verification, and support submissions.
- Uploads are limited to five attempts per 15 minutes and 10 MB per PDF. Support
  submission is rate-limited and validates subject/message lengths.
- Database indexes are created before the API starts. Startup fails if MongoDB is
  unavailable or required indexes cannot be installed.
- Configure MongoDB network access and backups for the deployment environment.
- Cloudinary assets are authenticated. Do not switch them to public delivery if
  purchased notes must remain private.
- Razorpay webhook requests are validated against the exact raw request body.
  Keep the webhook secret separate from the API key secret.

## Build, lint, and backend tests

Run the frontend checks from the `frontend` directory:

```sh
npm run build
npm run lint
```

Run the backend API tests from the `backend` directory:

```sh
npm test
```

The backend tests use Node's built-in test runner and stub database lookups, so
they do not require MongoDB or live Cloudinary, SMTP, or Razorpay credentials. The
backend starts with `npm start`.

## Deploying the Vercel frontend with the Render backend

The root [`vercel.json`](vercel.json) configures the Vercel Services deployment.
[`frontend/vercel.json`](frontend/vercel.json) also configures a standalone Vite
deployment when Vercel's project root is set to `frontend`. Both forward `/api/*`
requests to `https://notes-platform-6yp8.onrender.com/api/*` and send other paths
to the frontend, with a fallback for client-side routes. For the Services setup,
connect the repository with its root directory set to the repository root and set
the project framework to **Services**.

Set the backend environment variables from `backend/.env.example` in Render's
environment settings, keeping secrets there. Set both `CLIENT_ORIGIN` and
`APP_URL` to `https://notes-platform-five.vercel.app`, and configure
`TRUST_PROXY_HOPS` for the Render proxy topology. The frontend keeps using
same-origin `/api` requests, so the browser session cookie remains first-party.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Backend exits before listening | Confirm `MONGO_URI`, MongoDB network access, and index creation. |
| Login/register says auth is not configured | Set `JWT_SECRET` in `backend/.env`, then restart the backend. |
| Cloudinary reports `Invalid cloud_name` | Use the Cloudinary **cloud name** identifier, not a display name; confirm there are no spaces and the credentials all belong to the same environment. |
| Upload returns a Cloudinary configuration error | Confirm all three Cloudinary variables are set in the backend environment and restart the backend. |
| Checkout reports Razorpay is not configured | Set all three Razorpay values, including `RAZORPAY_WEBHOOK_SECRET`, and restart the API. |
| Payment succeeds but download is not available yet | Check Razorpay's payment status and webhook delivery. Only captured payments unlock downloads. |
| PDF download is blocked after a successful upload | Check Cloudinary's authenticated delivery settings and whether PDF delivery is enabled for the product environment. |
| Password reset/support email is not sent | Verify SMTP host, port, username, password, sender values, `APP_URL`, and `SUPPORT_EMAIL`. |

