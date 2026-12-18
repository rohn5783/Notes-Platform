# Notes Platform

Notes Platform is a marketplace where learners can discover and purchase study notes, and an authorized seller can upload protected PDF materials. The project demonstrates a React application, a Fastify API written in TypeScript, MongoDB persistence, secure file delivery, cookie-based authentication, payment confirmation, and backend tests.

## What it solves

Students often need focused material for a subject or exam, while note creators need a simple way to publish and sell their work. Notes Platform brings those workflows together and keeps PDF access behind authentication and purchase checks.

## Features

- Buyer registration, email verification, password login, Google sign-in, password reset, and logout.
- A single configured seller account with note drafts, PDF upload, and a published notes catalog.
- Razorpay checkout created on the server, signature verification, webhook handling, and purchase records.
- Authenticated PDF access for the seller and buyers with a completed order.
- Buyer and seller dashboards, order and payment history, profile settings, and support tickets.
- Valkey-backed PDF/catalog caching and shared rate limits, with a documented local fallback.

## Technology and architecture

| Area | Technology |
| --- | --- |
| Frontend | React 19, React Router, Vite |
| API | Node.js, Fastify 5, TypeScript 7 |
| Database | MongoDB, Mongoose |
| Cache and rate limits | Valkey (Redis-compatible protocol) |
| Authentication | HTTP-only JWT cookies, Google Identity Services |
| Payments | Razorpay Standard Checkout and webhooks |
| PDF storage | Authenticated Cloudinary raw assets |
| Email | SMTP through Nodemailer |

The browser calls the Fastify API. The API reads and writes MongoDB, optionally uses Valkey for caching and rate limits, sends mail through configured SMTP, asks Razorpay to create and confirm payments, and issues short-lived Cloudinary download links only after authorization checks.

```text
frontend/src  ->  backend/src/features
                         |       |       |
                      MongoDB  Valkey  external providers
                                      SMTP / Razorpay / Cloudinary
```

## Repository layout

```text
backend/
  src/
    config/       MongoDB, Valkey, Razorpay, and email configuration
    features/     auth, buyer, seller, notes, orders, and support modules
    middleware/   authentication, roles, and rate limiting
    app.ts        Fastify application composition
  scripts/        trusted operator utilities
  test/           Node test-runner API tests
  server.ts       TypeScript backend entry point
frontend/
  src/api/      frontend API clients
  src/pages/    registration, verification, and dashboards
  vite.config.js
```

## Prerequisites

- Node.js 22 or newer and npm.
- MongoDB for running the API.
- Valkey is optional for local development; without it, the catalog reads from MongoDB and rate limits use process memory. To run local Valkey, see backend/README.md.
- SMTP, Google, Cloudinary, and Razorpay credentials are optional for local startup, but their associated features require configuration.

## Local development

Install dependencies separately in both applications:

```sh
cd backend
npm ci
copy .env.example .env
```

Set at least `MONGO_URI`, a long random `JWT_SECRET`, and local `CLIENT_ORIGIN` in `backend/.env`. Start the API in one terminal:

```sh
npm run dev
```

In another terminal:

```sh
cd frontend
npm ci
copy .env.example .env
npm run dev
```

The Vite server proxies `/api` to `http://localhost:3000`. If the frontend and API run on different origins, set `VITE_API_BASE_URL` at build time to the API HTTPS origin (for example, `https://api.example.com`; the client appends `/api`) and configure the backend CORS origin and production cookie settings accordingly.

## Backend environment

Start from `backend/.env.example`; values below are placeholders, not credentials.

| Variable | Purpose |
| --- | --- |
| `PORT` | API port; defaults to `3000`. |
| `MONGO_URI` | MongoDB connection string. |
| `JWT_SECRET` | Long, random signing secret; required for authentication. |
| `CLIENT_ORIGIN` | Exact browser origin allowed by credentialed CORS. |
| `TRUST_PROXY_HOPS` | Number of trusted reverse-proxy hops; set to the deployment topology. |
| `VALKEY_URL` | Optional Valkey URL for shared cache and rate limits; use the URL supplied by the provider. |
| `REDIS_URL` | Temporary rollback fallback only when `VALKEY_URL` is unset. |
| `APP_URL` | Application origin for password reset links. |
| `VERIFICATION_BASE_URL` | Application origin for email-verification links; falls back to `APP_URL`. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | SMTP transport credentials. |
| `MAIL_FROM_NAME`, `MAIL_FROM_EMAIL` | Sender shown in transactional emails. |
| `SUPPORT_EMAIL` | Destination for support-ticket email notifications. |
| `GOOGLE_WEB_CLIENT_ID`, `GOOGLE_MOBILE_CLIENT_ID` | Google OAuth client IDs accepted by backend token verification; the web client ID is exposed through public config. |
| `SELLER_EMAIL` | Verified Google email authorized for the single seller account. |
| `WHATSAPP_SUPPORT_PHONE` | Optional public support number, digits including country code. |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Backend-only authenticated PDF storage credentials. |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Razorpay checkout credentials; never expose the secret. |
| `RAZORPAY_WEBHOOK_SECRET` | Secret used to authenticate the exact webhook request body. |

Never put SMTP, JWT, Cloudinary, or Razorpay secrets in `VITE_` variables. Frontend build variables are public.

### MongoDB and Valkey

MongoDB is required; startup fails if it cannot connect or install required indexes. Startup migrates accounts missing `emailVerified` to verified to preserve access for pre-existing users, while new accounts default to unverified. The startup migration also renames legacy `priceCents`, `amountCents`, and `originalAmountCents` fields to `pricePaise`, `amountPaise`, and `originalAmountPaise`. Existing numeric values are already INR paise and are not converted. Back up MongoDB before first deployment of a release that runs these migrations.

Valkey is optional. If it is unset or unavailable, API rate limits fall back to process-local memory and catalog cache requests fall back to MongoDB. Use Valkey in multi-instance deployments so sensitive action limits are shared. The existing node-redis client is retained because Valkey speaks the Redis-compatible protocol.

For local development, set a local-only `VALKEY_PASSWORD` in `backend/.env`, then run `docker compose --env-file backend/.env -f backend/compose.valkey.yaml up -d`. Set `VALKEY_URL=redis://:your-local-password@127.0.0.1:6379`. The optional container binds to localhost, requires authentication, and disables persistence because the current cached data can be regenerated.

### Email verification

Configure SMTP and `VERIFICATION_BASE_URL` (or `APP_URL`) to enable verification links. New password-based accounts cannot sign in until they verify. Verification links expire after 30 minutes and are single-use; resend requests are rate limited and cooled down. Google sign-in is accepted only when Google's verified identity token explicitly reports `email_verified: true`.

### Google seller setup

Set `GOOGLE_WEB_CLIENT_ID` and `SELLER_EMAIL` in the backend environment. The matching Google identity must have a provider-verified email. At most one seller account is allowed. For an operator-provisioned seller, follow the safer instructions in [backend/README.md](backend/README.md) and remove temporary provisioning credentials afterward.

### Cloudinary PDF delivery

PDFs are uploaded as authenticated raw assets with a 10 MB limit. Keep all Cloudinary credentials on the backend. The API checks seller ownership or a completed buyer order before generating a short-lived private download URL. Some Cloudinary accounts require enabling PDF delivery in their security settings.

Failed uploads leave their seller-owned note as a draft so the seller can retry with the same note ID or delete it from the dashboard. Deletion checks for active or completed orders, removes the referenced Cloudinary asset first, and only then removes the database record. If saving a completed upload fails, the API attempts to remove the just-uploaded asset. There is no scheduled sweep for drafts abandoned indefinitely or assets left behind by a process crash; review those manually in MongoDB and Cloudinary before deletion.

### Razorpay test mode

Use Razorpay test credentials first. Configure `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` on the backend. Set a webhook URL ending in `/api/webhooks/razorpay` and subscribe to `payment.captured`, `order.paid`, and `payment.failed`; subscribe to `payment.authorized` when using manual capture. Order amount comes from the stored note price, represented in integer INR paise. The API grants a paid purchase only after Razorpay reports a captured payment. Fetching buyer orders also reconciles pending checkouts from the last 48 hours against Razorpay, so webhook delivery and the frontend verification callback are not the only recovery paths. The current checkout contract creates one note per order. No real payment credentials are needed for the automated test suite.

## Commands

Backend, from `backend/`:

```sh
npm test
npm run build
npm start
npm run dev
npm run provision:seller
```

Frontend, from `frontend/`:

```sh
npm run dev
npm test
npm run lint
npm run build
npm run preview
```

The repository's CI runs backend tests, frontend lint, and the production frontend build on pushes to `main` and pull requests.

## API overview

All routes are under `/api`. Authentication uses an HTTP-only cookie; buyer and seller routes also enforce their role and verified email. `POST /api/auth/register` creates an unverified account without a session. `POST /api/auth/verify-email` consumes a link token, and `POST /api/auth/resend-verification` sends a generic, rate-limited response. Google sign-in uses `POST /api/auth/google`.

| Endpoint | Access | Purpose |
| --- | --- | --- |
| `GET /api/ping` | Public | Application liveness response. |
| `GET /api/health` | Public | Lightweight warm-up response; does not query MongoDB. |
| `GET /health/live` | Public | Liveness probe. |
| `GET /health/ready` | Public | MongoDB readiness status. |
| `GET /api/config/public` | Public | Google client ID and optional support number. |
| `POST /api/auth/register` | Public, rate limited | Create an unverified buyer account. |
| `POST /api/auth/login` | Public, rate limited | Create a session for a verified account. |
| `POST /api/auth/google` | Public, rate limited | Verify a Google identity and sign in. |
| `POST /api/auth/logout` | Public | Clear the session cookie. |
| `GET /api/auth/me` | Session | Read the current public account. |
| `POST /api/auth/verify-email` | Public, rate limited | Verify an email using a single-use token. |
| `POST /api/auth/resend-verification` | Public, rate limited | Request another verification email. |
| `POST /api/auth/forgot-password` | Public, rate limited | Request a password reset link. |
| `POST /api/auth/reset-password` | Public, rate limited | Consume a reset token and revoke old sessions. |
| `GET /api/buyer/notes` | Verified buyer | List purchasable published notes. |
| `POST /api/buyer/notes/:noteId/checkout` | Verified buyer | Create/reuse a server-priced checkout; send an `Idempotency-Key`. |
| `POST /api/buyer/checkout/verify` | Verified buyer | Verify Razorpay signature and provider status. |
| `GET /api/buyer/notes/:noteId/file` | Verified buyer with completed purchase | Download the protected PDF. |
| `GET /api/buyer/orders` | Verified buyer | Read buyer-owned order history. |
| `PATCH /api/buyer/profile`, `POST /api/buyer/support` | Verified buyer | Update own profile or create a support request. |
| `GET /api/seller/dashboard`, `/notes`, `/orders`, `/payments` | Verified seller | Read seller-owned dashboard data. |
| `POST /api/seller/notes` | Verified seller | Create a draft with metadata and price in paise. |
| `PUT /api/seller/notes/:noteId/file` | Verified owner | Upload a PDF; a complete valid upload publishes the note. |
| `GET /api/seller/notes/:noteId/file` | Verified owner | Download own PDF. |
| `DELETE /api/seller/notes/:noteId` | Verified owner | Delete a note when no active or completed order blocks it. |
| `PATCH /api/seller/profile`, `POST /api/seller/support` | Verified seller | Update own profile or create support request. |
| `POST /api/webhooks/razorpay` | Razorpay signature | Process provider events using the raw request body. |

## Security and operational behavior

- JWTs are stored in HTTP-only, `SameSite=Lax` cookies and are never returned in JSON. Production sets `Secure`; password reset increments token version to revoke sessions.
- CORS allows the configured `CLIENT_ORIGIN` with credentials. Set `TRUST_PROXY_HOPS` correctly behind a reverse proxy.
- Authentication and sensitive endpoints are rate limited. Valkey provides shared limits when available.
- Buyer and seller APIs require a verified email and matching role. Note uploads are seller-scoped; published PDFs are private in Cloudinary.
- Seller access is determined from the authenticated user's MongoDB `role` field (`buyer` or `seller`). The middleware loads the user by `userId`, sets `req.userRole`, and then `requireRole("seller")` blocks routes that should only be used by the seller account. This keeps authorization on the server and avoids trusting any client-supplied role value.
- The frontend never supplies the final amount. Note and order prices use integer paise, and Razorpay amount values are compared against the stored order amount.
- Request logs are JSON and include a request ID, method, path, result, and duration. They omit request bodies, credentials, cookies, and payment secrets. Liveness remains available without MongoDB; readiness reports MongoDB state.

### Current seller-check flow

The current implementation checks seller status as follows:

1. A user is created with a `role` in MongoDB, defaulting to `buyer`.
2. `authUser` verifies the JWT and fetches the current document from `users`.
3. The middleware stores `req.userRole = user.role` and `req.user = { role: user.role }`.
4. Seller routes mount `authUser` and `requireRole("seller")` before the route handlers run.
5. Only the configured Google email (`SELLER_EMAIL`) can be promoted to `seller`, and a partial unique index prevents a second seller row.

This is the authoritative seller check used by the backend today.

## Troubleshooting

- **API startup says `MONGO_URI` is missing:** copy `backend/.env.example` to `backend/.env` and configure a reachable MongoDB instance.
- **Login says email verification is required:** configure SMTP and `VERIFICATION_BASE_URL`, then use the resend form on `/verify-email`. Existing pre-verification accounts are marked verified by the startup compatibility migration.
- **Razorpay checkout is unavailable:** confirm all three Razorpay values are set in the backend environment and use test keys while developing.
- **PDF upload is unavailable:** confirm the three Cloudinary backend variables, PDF delivery settings, and that the file is a valid PDF no larger than 10 MB.
- **Rate limits seem instance-local:** configure a reachable `VALKEY_URL`; otherwise the documented memory fallback is active.
- **Browser API requests fail across origins:** set `VITE_API_BASE_URL` at frontend build time and make `CLIENT_ORIGIN` exactly match the deployed frontend origin.
- **PowerShell blocks `npm`:** use `npm.cmd` in PowerShell or enable the approved npm script execution policy for your environment.

## Deployment

The Fastify API is available at `https://notes-platform-4dbf.onrender.com`. The Vercel frontend at `https://notes-platform-five.vercel.app` proxies `/api` to this backend through `frontend/vercel.json`, keeping session cookies same-origin. Set the backend's `CLIENT_ORIGIN` to the exact frontend origin. Configure all backend secrets in Render; set `NODE_ENV=production`, SMTP, MongoDB, and the appropriate provider credentials. For Valkey migration, set `VALKEY_URL` to the connection URL shown in the Render Valkey service's Connect menu. Prefer the internal URL when both services share a region; Render's external URL uses TLS. Keep the existing Redis service and `REDIS_URL` available for rollback until Valkey is verified. Run the backend startup migration against a backup before directing traffic to a new release. Configure the Razorpay webhook and verify it in test mode before accepting live payments. Do not publish `.env` files or provider credentials.

## Future improvements

- Add integration tests against ephemeral MongoDB and Valkey services for full webhook concurrency and transaction behavior.
- Add an audited scheduled cleanup for abandoned drafts and unreferenced Cloudinary objects.
- Add an API schema and generated contract checks for frontend and backend payloads.
- Add end-to-end browser tests for registration, checkout, and protected file access.
