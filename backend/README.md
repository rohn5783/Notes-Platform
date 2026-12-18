# Backend configuration and authentication

## Source layout

Backend code lives in `src/`. Feature-specific routes, controllers, models, and
services are grouped under `src/features/` (`auth`, `buyer`, `seller`, `notes`,
`orders`, and `support`). Shared provider setup is in `src/config/`, while
authentication and rate-limit middleware is in `src/middleware/`. The Fastify
composition is in `src/app.ts`; `server.ts` loads environment settings, connects
dependencies, and starts the listener. TypeScript builds to `dist/` before the
production server starts.

## Existing Render API

The frontend uses the Render API at
`https://notes-platform-4dbf.onrender.com`. Deploy the backend directly as
a Render Node web service with root directory `backend`, build command
`npm ci && npm run build`, start command `node dist/server.js`, and health-check
path `/health/live`. Set `CLIENT_ORIGIN` to the exact deployed frontend origin.
Configure
`MONGO_URI`, `VALKEY_URL`, and other credentials in Render's environment settings;
use external or managed datastores. The frontend's `/api` rewrite is configured
in `frontend/vercel.json`.

See the [project README](../README.md) for full-stack installation, Cloudinary
and Razorpay setup, API routes, and deployment guidance.

## Authentication roles

Buyer signup is open. Seller accounts can only be created or linked through
Google sign-in when Google's verified email matches the server-side
`SELLER_EMAIL`. Set this value only in the backend environment. The user
collection has a database-level partial unique index that permits at most one
seller account, including during concurrent signups.

The actual seller authorization check is server-side and based on the user's
MongoDB `role` value. In `src/middleware/auth.middleware.ts`, the token is
verified and the user is loaded from the database, then `req.userRole = user.role` is assigned. Seller
routes are mounted with `authUser` and `requireRole("seller")`, so a user must
have `role: "seller"` in the database to access `/api/seller/*`. The client can
never grant seller access by itself because the backend re-checks the database on
every request.

## Valkey caching and rate limiting

Set `VALKEY_URL` in the backend environment. Use a local authenticated URL such
as `redis://:your-local-password@127.0.0.1:6379`; for Render, copy the connection
URL from the Valkey service's Connect menu. Prefer the internal URL when the
backend and Valkey service share a region; external connections use TLS. The
buyer notes catalog is cached for
two minutes and invalidated when a seller publishes or deletes a note. API and
sensitive action rate limits use shared Valkey counters across server instances.
If Valkey is unavailable or `VALKEY_URL` is unset, catalog requests read from
MongoDB and rate limits fall back to per-process memory. During migration only,
`REDIS_URL` is used when `VALKEY_URL` is unset; once Valkey is verified, remove
the old variable.

The existing node-redis 6.3.0 client is retained because it uses the Redis
protocol supported by Valkey. No new client dependency is needed. For local
development, copy `backend/.env.example`, set a private local-only
`VALKEY_PASSWORD`, and run:

```sh
docker compose --env-file backend/.env -f backend/compose.valkey.yaml up -d
```

The optional Valkey container binds only to localhost, requires a password, and
does not persist cache data.

### Render migration and rollback

1. Copy the Valkey connection URL from Render's Connect menu. Keep the URL in
   Render's environment settings only. Use the internal URL when both services
   are in the same region; use the external TLS URL only when required.
2. In Render, set `VALKEY_URL` to the copied URL. Keep the existing Redis
   service and `REDIS_URL` configured during validation; `VALKEY_URL` takes
   precedence whenever both are present.
3. Deploy the backend and confirm a `Connected to Valkey` log entry. Confirm
   catalog caching, PDF retrieval for an authorized buyer, rate limits, and
   checkout idempotency/locks. Do not delete the old Redis service yet.
4. Roll back by unsetting `VALKEY_URL` in Render and redeploying. The app then
   uses the still-configured `REDIS_URL`. Remove the old Redis service only
   after the Valkey deployment has been verified and the rollback window ends.

## Provision the seller account

Set `SELLER_EMAIL` to the authorized seller's email address in the backend
environment. The seller must sign in through Google with that verified address.
Password-based signup always creates a buyer account, and Google signup for any
other email creates a buyer account. The server and database both enforce the
single-seller limit.

Alternatively, create the seller from a trusted operator environment by setting
`SELLER_USERNAME` and `SELLER_PASSWORD` temporarily, with `SELLER_EMAIL` set to
the authorized seller address, then run `npm run provision:seller` from this
directory. Use a unique, random password with at least 12 characters and remove
the username and password values afterward. The command refuses to overwrite an
existing seller and hashes the password with the same bcrypt configuration used
by normal accounts. Never add secrets to source control.

The application migrates accounts without a role to `buyer` at startup and
installs its database indexes before listening for requests. Startup fails closed
if MongoDB is unavailable or the one-seller index cannot be created. Authentication
middleware reads the current role from MongoDB. Buyer and seller API routes require
the matching role.

New password accounts require email verification before sign-in or access to buyer
and seller APIs. Configure `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`,
`MAIL_FROM_EMAIL`, and `VERIFICATION_BASE_URL` (or `APP_URL`) for verification
and password-reset delivery. Tokens are random, stored hashed, expire, and are
single use. Existing accounts without the verification field are migrated as
verified to preserve access. Google sign-in requires Google's verified identity
claim before it marks an account verified.

Sessions use an `httpOnly` cookie; the JWT is not returned in API response JSON.
Production deployments must set `JWT_SECRET`, `MONGO_URI`, `CLIENT_ORIGIN`,
`APP_URL`, `GOOGLE_WEB_CLIENT_ID` and/or `GOOGLE_MOBILE_CLIENT_ID` (when Google sign-in is enabled), `SUPPORT_EMAIL`,
`WHATSAPP_SUPPORT_PHONE` (when the floating WhatsApp widget is enabled),
`VALKEY_URL` (for shared caches, API rate limits, and locks; `REDIS_URL` is a temporary fallback),
the Cloudinary cloud name/API key/API secret, the three
Razorpay credentials, and the appropriate `TRUST_PROXY_HOPS` value for the proxy
setup. Keep Cloudinary and Razorpay secrets only in the backend secret store. PDFs are uploaded as authenticated raw
assets, limited to 10 MB. Seller downloads and buyer downloads after a completed
purchase use short-lived URLs, with ownership or completed-order checks performed
by the API first. Cloudinary free environments may block PDF delivery by default;
enable PDF delivery in that environment's security settings if applicable.

Buyer endpoints are mounted at `/api/buyer` and require a buyer session. The notes
catalog returns only published notes with stored PDF assets. Profile edits and
support tickets are scoped to the authenticated buyer. Configure Razorpay with
`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET`. Create a
Razorpay webhook targeting `/api/webhooks/razorpay` and subscribe to
`payment.captured` and `payment.failed`.
Also subscribe to `payment.authorized` if the account uses manual capture. The app
creates payment orders on the server, verifies checkout signatures, captures
authorized payments, and only grants PDF downloads after Razorpay reports a
captured payment. Use Razorpay test keys until test transactions and webhook
delivery are confirmed. The payment records show gross captured amounts; bank
settlements and seller payouts are managed through the merchant's Razorpay account
and are not initiated by this application.

Order and payment pages read seller-owned records from their MongoDB collections.
Order creation uses server-side note prices in integer INR paise; client requests
cannot set amounts or mark orders and payments complete. MongoDB startup renames
the historical `*Cents` money fields to `*Paise` without changing their numeric
values. Back up the database before the first deployment that runs this migration.
