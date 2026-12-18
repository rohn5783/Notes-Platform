# Notes Platform (`NoteVault`) — Android Mobile Migration Plan

**Document Status:** Phase 1 & Phase 2 Complete (Source-Verified Architecture Analysis & Migration Blueprint)  
**Target Stack:** React Native · TypeScript · Expo (Development Build / Prebuild) · Expo Router · React Native `StyleSheet`  
**Minimum Android Support:** Android 8.0 Oreo (**API Level 26**) through Android 16+ (Latest Target SDK supported by Expo SDK)  
**Repository Scope:** `notes-platform/` (preserving existing `frontend/` and `backend/` without disruption)

---

## 1. Existing Architecture Overview

### 1.1 Verified Repository Directory Structure

```text
notes-platform/
├── .github/workflows/ci.yml        # CI: backend tests/build, frontend test/lint/build
├── package.json                    # Root dev script running backend & frontend concurrently
├── README.md                       # Project documentation
├── backend/                        # Node.js + Fastify 5 + TypeScript 7 REST API
│   ├── package.json
│   ├── tsconfig.json
│   ├── server.ts                   # Entry point: dotenv, connectDB(), connectRedis(), Fastify listen
│   ├── scripts/create-seller.ts    # CLI utility to provision seller account
│   ├── test/
│   │   ├── api.test.ts             # 41 Node test-runner HTTP/unit tests
│   │   └── offline-download.test.ts# 4 watermark + offline PDF download tests
│   └── src/
│       ├── app.ts                  # Fastify app, CORS, Helmet, Cookie, raw parsers, rate limits, routes
│       ├── config/
│       │   ├── cloudinary.ts       # Cloudinary v2 SDK setup
│       │   ├── mailer.ts           # Nodemailer SMTP (verification, password reset, support)
│       │   ├── notes.database.ts   # Mongoose connection, startup migrations, index setup
│       │   ├── razorpay.ts         # Razorpay client, HMAC signature verifiers
│       │   └── redis.ts            # Redis catalog cache + rate limit fallback
│       ├── middleware/
│       │   ├── auth.middleware.ts  # JWT verification (Cookie OR Bearer), email verification, role guard
│       │   └── redis-rate-limit.ts # Redis-backed sliding store with memory fallback
│       ├── types/
│       │   ├── api.ts
│       │   └── fastify.d.ts
│       └── features/
│           ├── auth/               # user.model.ts, auth.routes.ts, auth.controller.ts
│           ├── buyer/              # buyer.routes.ts, buyer.controller.ts, demo.controller.ts, notes-download.controller.ts
│           │   └── services/       # pdf-storage.service.ts, watermark.service.ts
│           ├── notes/              # note.model.ts, notes.routes.ts
│           ├── orders/             # order.model.ts, payment.model.ts
│           ├── seller/             # seller.routes.ts, seller.controller.ts
│           └── support/            # support-ticket.model.ts
└── frontend/                       # React 19 + Vite 8 + React Router 7 SPA (Vercel)
    ├── index.html                  # Loads Google Fonts (Inter, Manrope) + Material Symbols Outlined
    ├── package.json
    ├── vite.config.js              # Dev proxy /api -> http://localhost:3000
    ├── vercel.json                 # Prod /api/* rewrite to Render + strict CSP headers
    └── src/
        ├── App.jsx                 # BrowserRouter, PrivateRoute, GuestRoute, public config retry loader
        ├── index.css               # Global CSS variables ("NotesMarket Dark UI Stitch Design System")
        ├── api/                    # base.js, auth.js, buyer.js, seller.js, money.js, publicConfig.js
        ├── context/                # AuthContext.jsx, auth-context.js, useAuth.js
        ├── hooks/                  # useTheme.js (localStorage theme persistence)
        ├── services/               # pdfjs.js, pdfStorage.js (IndexedDB), pdfValidation.js, securePdfService.js
        ├── components/             # BookCover, DashboardTopbar, GoogleSignInButton, ThemeToggle,
        │                           # WhatsAppSupportWidget, DemoPdfViewer, PdfViewer, ProtectedPdfReader
        └── pages/
            ├── Login/
            ├── Register/
            ├── ForgotPassword/
            ├── ResetPassword/
            ├── VerifyEmail/
            ├── Home/               # Legacy unused dashboard view
            ├── BuyerDashboard/     # BuyerLayout, BuyerOverview, BuyerNotes, BuyerPurchaseHistory, BuyerSettings, BuyerSupport
            └── SellerDashboard/    # SellerLayout, SellerOverview, SellerNotes, SellerOrders, SellerPayments, SellerSettings
```

### 1.2 Installed Dependencies Summary

- **Backend (`notes-platform/backend/package.json`):**
  - Runtime: `fastify` (`^5.12.8`), `@fastify/cookie` (`^11.1.5`), `@fastify/cors` (`^11.4.3`), `@fastify/helmet` (`^13.2.0`), `@fastify/rate-limit` (`^11.3.0`), `mongoose` (`^9.11.0`), `redis` (`^6.3.0`), `jsonwebtoken` (`^9.0.2`), `bcryptjs` (`^3.0.2`), `google-auth-library` (`^11.2.0`), `cloudinary` (`^2.11.0`), `razorpay` (`^2.9.8`), `pdf-lib` (`^1.17.1`), `nodemailer` (`^10.0.16`), `dotenv` (`^18.0.5`).
  - Dev: `tsx` (`^4.23.15`), `typescript` (`^7.0.2`), `@types/node`, `@types/jsonwebtoken`.
- **Frontend (`notes-platform/frontend/package.json`):**
  - Runtime: `react` (`^19.2.8`), `react-dom` (`^19.2.8`), `react-router-dom` (`^7.18.4`), `axios` (`^1.20.0`), `localforage` (`^1.10.0`), `react-pdf` (`^11.0.0`).
  - Dev: `vite` (`^8.3.0`), `eslint` (`^10.10.0`), `@vitejs/plugin-react` (`^6.1.1`).

### 1.3 Data Flow & External Services

```text
[Existing Web Frontend (Vercel)] ── /api rewrite ──┐
                                                   ├──▶ [Fastify 5 REST API (Render / Node 22)]
[New Android App (Expo / RN)] ─── Bearer JWT ──────┘       ├── MongoDB (Mongoose: Users, Notes, Orders, Payments, SupportTickets)
                                                           ├── Redis (Catalog cache 120s + distributed rate limiting; memory fallback)
                                                           ├── Cloudinary (Private authenticated raw PDFs + public cover images)
                                                           ├── Razorpay (Server orders in paise, signature + fetch verify, webhooks)
                                                           ├── Google OAuth2 (verifyIdToken against GOOGLE_WEB_CLIENT_ID and GOOGLE_MOBILE_CLIENT_ID)
                                                           └── SMTP / Nodemailer (Verification, Password Reset, Support emails)
```

### 1.4 Branding & Visual Identity Analysis (Important Finding)

Contrary to generic templates, inspection of `frontend/src/index.css`, `Login.css`, `SellerDashboard.css`, and `BuyerDashboard.css` reveals that the existing product (**NoteVault — Notes Platform**) uses a distinct **"Forest & Burnt-Orange Editorial Design System"** (with a secondary Light Parchment mode):

| Token | Dark Mode (Default) | Light Mode | Usage |
| --- | --- | --- | --- |
| Primary Background | `#071c17` | `#f5f1e7` | App canvas / screens |
| Surface Low (Cards/Sidebar) | `#0b241d` | `#fffdf7` | Auth cards, note cards, panels |
| Surface Container (Inputs) | `#102b23` | `#f0eadc` | Inputs, stat cards, search bar |
| Surface High / Highest | `#17382c` / `#1d4234` | `#e8dfce` / `#ddd1bc` | Interactive chips, secondary buttons |
| Primary Accent | `#ff8b4c` → `#ff702e` | `#d9551d` / `#bc4818` | Primary CTAs, active tabs, badges |
| Text On Primary Accent | `#17241b` | `#17241b` (or `#fff`) | High-contrast dark ink on orange buttons |
| Primary Text | `#f7f4ec` | `#102b23` | Headings, body titles |
| Muted / Secondary Text | `#b9c2b9` | `#5e6b62` | Subtitles, metadata |
| Border / Subtle Border | `#233d32` / `#1a3329` | `#d7cebd` / `#e9e1d3` | Card outlines, dividers |
| Semantic Success / Error / Pending | `#34d399` / `#f87171` / `#fbbf24` | `#15803d` / `#b91c1c` / `#ffb84e` | Order/upload status pills, alerts |
| Typography | `Manrope` (700/800) + `Inter` (400–600) | Same | Display headlines & UI copy |

> **Design Decision Note:** The mobile app should adopt **NoteVault's actual Forest Green (`#071c17`) + Burnt Orange (`#ff702e`/`#ff8b4c`) + Warm Ivory (`#f7f4ec`)** brand identity (alongside Light Parchment mode support via Theme toggle) so it looks and feels like the official Android companion to the existing web app, rather than imposing an unrelated generic black-and-white palette. High-contrast monochrome surfaces can remain accessible in dark/light theme tokens if requested.

---

## 2. Existing Features Inventory

### 2.1 Authentication & Account Lifecycle
1. **Buyer Password Registration (`POST /api/auth/register`):**
   - Validates `username` (`^[a-zA-Z0-9_]{3,30}$`), `email` (max 254), `password` (8–128 chars).
   - Forces `role = "buyer"` (explicitly rejects `role === "seller"` with `403`).
   - Creates account with `emailVerified: false`, generates SHA-256 hashed 32-byte token (30-min TTL), sends verification email, does **not** start a session.
2. **Email Verification & Resend (`POST /api/auth/verify-email`, `POST /api/auth/resend-verification`):**
   - Consumes 64-hex verification token once (`$gt: new Date()`, `emailVerified: false`).
   - Resend enforces 60-second cooldown and returns generic `202` to prevent email enumeration.
3. **Password Login (`POST /api/auth/login`):**
   - Verifies email + bcrypt hash (`10` salt rounds). Blocks unverified users with `403` and `code: "EMAIL_VERIFICATION_REQUIRED"`.
   - Signs JWT (`{ userId, tokenVersion }`, 1-day expiry) and sets `httpOnly`, `SameSite=Lax`, `Secure` (prod) `token` cookie.
4. **Google Sign-In (`POST /api/auth/google`):**
   - Accepts `{ credential }` (Google ID Token), verifies via `OAuth2Client.verifyIdToken` against `GOOGLE_WEB_CLIENT_ID` and `GOOGLE_MOBILE_CLIENT_ID`, requires `email_verified === true`.
   - Links or creates user; auto-promotes to `"seller"` if email is listed in `SELLER_EMAIL` (supports comma-separated or JSON array in `auth.controller.ts`).
5. **Password Reset (`POST /api/auth/forgot-password`, `POST /api/auth/reset-password`):**
   - Generates 64-hex token (15-min TTL), emails link `${APP_URL}/reset-password#token=...`.
   - Reset updates password hash and increments `tokenVersion` to invalidate all active JWT sessions.
6. **Session Read & Logout (`GET /api/auth/me`, `POST /api/auth/logout`):**
   - Hydrates current user (`id`, `username`, `displayName`, `email`, `role`, `emailVerified`); clears cookie on logout.

### 2.2 User Roles & Permissions (`buyer` vs `seller`)
- **Important Codebase Fact:** There is **no `admin` role** in MongoDB or Fastify middleware. The system strictly defines two roles in `user.model.ts`: `"buyer"` and `"seller"`.
- **Role Enforcement (`auth.middleware.ts`):**
  - `authUser` verifies JWT (`req.cookies?.token` **or** `Authorization: Bearer <token>`), queries MongoDB `User` to check `tokenVersion` match, and sets `req.userId`, `req.userRole`, `req.emailVerified`, and `req.user`.
  - `requireRole("buyer")` / `requireRole("seller")` blocks cross-role requests with `403`.
  - `requireVerifiedEmail` blocks unverified accounts with `403` (`EMAIL_VERIFICATION_REQUIRED`).
- **Admin / Creator Mapping:** All administrative management (note creation/publishing, PDF/cover/demo uploads, order monitoring, revenue/payment tracking, seller profile & support) lives in the **Seller Studio** (`role === "seller"`).

### 2.3 Buyer Features
1. **Home / Discovery Overview (`BuyerOverview.jsx`):**
   - Hero banner with featured note preview, quick links to Marketplace and Library, inline subject filter + search, top 6 published notes grid.
2. **Notes Marketplace & Library (`BuyerNotes.jsx`):**
   - Catalog (`GET /api/buyer/notes`) displays published notes with uploaded PDFs (`coverImageUrl`, `title`, `subject`, `description`, `pricePaise`, `discountPercent`, `fileSize`, `demoPageCount`, `sellerId.displayName/username`).
   - Client-side category chip filter (`subject`), search (title/subject/description), sorting (`newest`, `price-low`, `price-high`, `title`), and toggle to **My Library** (`?view=library`, filtered by `purchasedNoteIds`).
   - Optional promo code input (shown only when `note.discountPercent` is present; validated server-side at checkout).
   - **Free Demo Preview (`DemoPdfViewer.jsx`):** When `demoPageCount > 0`, streams watermarked 1–5 page demo PDF via `GET /api/buyer/notes/:noteId/demo-preview` with a "Buy full note" CTA in footer.
   - **Free Notes (`pricePaise === 0`) & 100% Discounted Notes:** Checkout creates a `completed` order directly without opening Razorpay.
   - **Paid Notes Checkout:** Creates Razorpay order on server with UUID v4 `Idempotency-Key`, opens Razorpay Checkout, verifies signature & provider capture via `POST /api/buyer/checkout/verify`, with polling fallback (`waitForPurchase`) against `GET /api/buyer/orders`.
   - **Protected Offline PDF Reader (`PdfViewer.jsx` + `ProtectedPdfReader.jsx`):** Fetches watermarked PDF from `GET /api/notes/offline-download/:noteId`, caches locally (IndexedDB on web), supports offline reading, zoom, rotation, page jump, and thumbnail sidebar.
3. **Payment & Purchase History (`BuyerPurchaseHistory.jsx`):**
   - Summary KPI cards (Total Orders, Completed Purchases, Total Spent in INR).
   - Server-backed order status filter (`all`, `completed`, `pending`, `cancelled`), pagination (`pageSize = 100`), expandable order details (Order ID, Subject, Seller, Promo code, Date).
   - Calling `GET /api/buyer/orders` automatically reconciles pending orders from the last 48 hours against Razorpay.
4. **Profile & Support (`BuyerSettings.jsx`, `BuyerSupport.jsx`, `WhatsAppSupportWidget.jsx`):**
   - Edit `displayName` and `username` (email is read-only).
   - Submit support ticket (saved to `SupportTicket` + optional SMTP email to `SUPPORT_EMAIL`).
   - Floating WhatsApp deep-link widget when `whatsappSupportPhone` is returned by `/api/config/public`.

### 2.4 Seller ("Admin / Creator Studio") Features
1. **Seller Overview (`SellerOverview.jsx`):**
   - Metrics: Published Notes count, Total Orders, Completed Sales, Captured Payments (INR), Recent Orders list, Published Notes list.
2. **My Notes & Uploads (`SellerNotes.jsx`):**
   - Create draft note (`title`, `subject`, `description`, `pricePaise`, optional `promoCode` + `discountPercent`) with live Marketplace card preview.
   - Upload optional cover image (`JPG`/`PNG`/`WebP`, max 5 MB) via raw `PUT`, or remove cover.
   - Upload required full PDF (max 10 MB) via raw `PUT` → transitions note from `draft` to `published`; retries reuse same `draftNoteId` on failure; replacing PDF blocked (`409`) if active/completed orders exist.
   - Upload optional Demo PDF (1–5 pages, max 10 MB) via raw `PUT` on published notes.
   - Edit note metadata (price locked `409` if active/completed orders exist).
   - Delete or archive note: archives note (`status: "archived"`, deletes demo & cover, preserves main PDF for existing buyers) if active/completed orders exist; hard-deletes Cloudinary assets + MongoDB document otherwise.
   - Preview/Download own PDF (`GET /api/seller/notes/:noteId/file`).
3. **Sales & Orders (`SellerOrders.jsx`):** Lists seller orders grouped by `pending`, `completed`, and `cancelled` (up to 200 recent).
4. **Payments & Payouts (`SellerPayments.jsx`):** Paginated (`pageSize = 50`) payment ledger with summary totals (`completedPaise`, `pendingPaise`, `transactionCount`), buyer info, method, status.
5. **Settings & Support (`SellerSettings.jsx`):** Edit seller `displayName`/`username`, submit support tickets.

---

## 3. Complete API Endpoints Inventory

All routes are served under the Fastify server (prefix `/api` except root & health probes).

### 3.1 System & Public Config
| Method | Path | Auth | Rate Limit | Request / Response Contract |
| --- | --- | --- | --- | --- |
| `GET` | `/` | Public | Global (100/15m) | `{ message: "API is running" }` |
| `GET` | `/health/live` | Public | Global | `{ status: "ok" }` |
| `GET` | `/health/ready` | Public | Global | `200`/`503`: `{ status, dependencies: { mongodb } }` |
| `GET` | `/api/health` | Public | Global | `{ status: "ok" }` |
| `GET` | `/api/ping` | Public | Global | `{ status: "Server is awake!" }` |
| `GET` | `/api/config/public` | Public | Exempted | `{ whatsappSupportPhone, googleClientId }` |

### 3.2 Authentication (`/api/auth`)
| Method | Path | Auth | Rate Limit | Request / Response Contract |
| --- | --- | --- | --- | --- |
| `POST` | `/api/auth/register` | Public | 10 / 15m | Body: `{ username, email, password, role? }` -> `201 { success, code, message, verificationEmailSent, user }` |
| `POST` | `/api/auth/verify-email` | Public | 5 / 15m | Body: `{ token }` (64-hex) -> `200 { success, message }` |
| `POST` | `/api/auth/resend-verification` | Public | 5 / 15m | Body: `{ email }` -> `202 { success, message }` |
| `POST` | `/api/auth/login` | Public | 10 / 15m | Body: `{ email, password }` -> Sets `token` cookie; `200 { success, message, user }` *(needs mobile bearer opt-in)* |
| `POST` | `/api/auth/google` | Public | 20 / 15m | Body: `{ credential }` (Google ID Token) -> Sets `token` cookie; `200 { success, message, user }` *(needs mobile bearer opt-in)* |
| `POST` | `/api/auth/logout` | Public | Global | Clears `token` cookie -> `200 { success, message }` |
| `GET` | `/api/auth/me` | `authUser` | Global | `200 { success, user }` |
| `POST` | `/api/auth/forgot-password` | Public | 5 / 15m | Body: `{ email }` -> `202 { success, message }` |
| `POST` | `/api/auth/reset-password` | Public | 10 / 15m | Body: `{ token, password }` -> `200 { success, message }` |

### 3.3 Buyer Endpoints (`/api/buyer`, `/api/notes`)
All `/api/buyer/*` routes enforce `authUser` + `requireRole("buyer")` + `requireVerifiedEmail`.

| Method | Path | Auth / Role | Rate Limit | Request / Response Contract |
| --- | --- | --- | --- | --- |
| `GET` | `/api/buyer/notes` | Verified Buyer | Global | `200 { success, notes }` (Redis cached 120s) |
| `GET` | `/api/buyer/notes/:noteId/demo-preview` | Verified Buyer | Global | `200` `application/pdf` (watermarked 1–5p demo binary) |
| `GET` | `/api/buyer/orders` | Verified Buyer | Global | Query: `?page=1&status=all\|pending\|completed\|cancelled` -> reconciles 48h pending -> `{ success, orders, purchasedNoteIds, summary, pagination }` |
| `POST` | `/api/buyer/notes/:noteId/checkout` | Verified Buyer | 10 / 15m | Header: `Idempotency-Key` (UUID v4); Body: `{ promoCode? }` -> `{ success, purchased: true, orderId }` OR `201 { success, checkout }` |
| `POST` | `/api/buyer/checkout/verify` | Verified Buyer | 20 / 15m | Body: `{ razorpayOrderId, razorpayPaymentId, razorpaySignature }` -> `{ success, status: "completed"\|"failed"\|"pending", orderId }` |
| `GET` | `/api/buyer/notes/:noteId/file` | Verified Buyer + Order | Global | `302` redirect to 5-min signed Cloudinary attachment URL |
| `GET` | `/api/buyer/notes/:noteId/offline-download` | Verified Buyer + Order | Global | `200` `application/pdf` (in-memory watermarked binary) |
| `GET` | `/api/notes/offline-download/:noteId` | `authUser` (Owner or Completed Buyer) | Global | `200` `application/pdf` (in-memory watermarked binary; used by web `securePdfService.js`) |
| `PATCH` | `/api/buyer/profile` | Verified Buyer | Global | Body: `{ username, displayName }` -> `{ success, user }` |
| `POST` | `/api/buyer/support` | Verified Buyer | 5 / 60m | Body: `{ subject, message }` -> `201 { success, ticket, message }` |

### 3.4 Seller ("Admin") Endpoints (`/api/seller`)
All `/api/seller/*` routes enforce `authUser` + `requireRole("seller")` + `requireVerifiedEmail`.

| Method | Path | Rate Limit | Request / Response Contract |
| --- | --- | --- | --- |
| `GET` | `/api/seller/dashboard` | Global | `{ success, dashboard: { noteCount, pendingOrders, completedOrders, totalOrders, paidPaise, pendingPaymentPaise } }` |
| `GET` | `/api/seller/notes` | Global | `{ success, notes }` (up to 100, newest first) |
| `POST` | `/api/seller/notes` | Global | Body: `{ title, subject, description, pricePaise, promoCode?, discountPercent? }` -> `201 { success, note }` |
| `PATCH` | `/api/seller/notes/:noteId` | Global | Body: same fields (price locked `409` if orders exist) -> `{ success, note }` |
| `PUT` | `/api/seller/notes/:noteId/cover` | 5 / 15m | Raw binary body (`image/jpeg\|png\|webp`, max 5 MB) -> `{ success, coverImageUrl }` |
| `DELETE` | `/api/seller/notes/:noteId/cover` | Global | Deletes Cloudinary cover -> `{ success: true }` |
| `PUT` | `/api/seller/notes/:noteId/file` | 5 / 15m | Raw binary body (`application/pdf`, max 10 MB) -> publishes note -> `{ success, note }` |
| `PUT` | `/api/seller/notes/:noteId/demo-file` | 5 / 15m | Raw binary body (`application/pdf`, 1–5 pages, max 10 MB) -> `{ success, demoPageCount, demoFileSize }` |
| `GET` | `/api/seller/notes/:noteId/file` | Global | `302` redirect to 5-min signed Cloudinary URL |
| `DELETE` | `/api/seller/notes/:noteId` | Global | Archives if orders exist (`{ success, archived: true, message }`), else deletes Cloudinary assets & DB record |
| `GET` | `/api/seller/orders` | Global | `{ success, orders }` (up to 200) |
| `GET` | `/api/seller/payments` | Global | Query: `?page=1` -> `{ success, summary, payments, pagination }` |
| `PATCH` | `/api/seller/profile` | Global | Body: `{ username, displayName }` -> `{ success, user }` |
| `POST` | `/api/seller/support` | 5 / 60m | Body: `{ subject, message }` -> `201 { success, ticket, message }` |

### 3.5 Webhooks
- `POST /api/webhooks/razorpay` — Validates raw request body HMAC SHA-256 (`x-razorpay-signature`) using `RAZORPAY_WEBHOOK_SECRET`; handles `payment.captured`, `order.paid`, `payment.authorized` (auto-captures), and `payment.failed`.

---

## 4. MongoDB Models & Business Constraints

1. **`User` (`user.model.ts`):**
   - `username` (unique, `^[a-zA-Z0-9_]+$`), `displayName` (max 80), `email` (unique, lowercase, max 254), `emailVerified` (`false` default), `emailVerificationToken/Expires/SentAt` (`select: false`), `googleId` (partial unique index), `password` (bcrypt 10 rounds, `select: false`), `role` (`"buyer" | "seller"`), `resetPasswordToken/Expires`, `tokenVersion` (`0` default, incremented on password reset).
   - Startup migration (`notes.database.ts`) backfills missing `role` -> `"buyer"`, missing `emailVerified` -> `true`, renames legacy `*Cents` -> `*Paise`, and drops legacy `single_seller_role` index.
2. **`Note` (`note.model.ts`):**
   - `sellerId`, `title` (<=120), `subject` (<=80), `description` (<=1000), `pricePaise` (integer `0..100000000`), `promoCode` (uppercase, 3–32), `discountPercent` (1–100), `cloudinaryPublicId/AssetId` (`select: false`), `coverImageUrl`, `coverImagePublicId` (`select: false`), `demoCloudinaryPublicId/AssetId`, `demoFileSize`, `fileSize`, `demoPageCount` (0–5), `status` (`"draft" | "published" | "archived"`).
3. **`Order` (`order.model.ts`):**
   - `sellerId`, `buyerId`, `noteId`, `idempotencyKey` (unique per `buyerId`), `activeCheckoutKey` (`${buyerId}:${noteId}`, unique sparse while pending, `$unset` when completed), `razorpayOrderId`, `razorpayPaymentId`, `checkoutReady`, `amountPaise`, `originalAmountPaise`, `promoCode`, `status` (`"pending" | "completed" | "cancelled"`).
4. **`Payment` (`payment.model.ts`):**
   - `sellerId`, `orderId`, `buyerId`, `amountPaise`, `paymentMethod`, `status` (`"pending" | "completed" | "failed" | "refunded"`), `providerOrderId` (unique partial), `providerReference` (unique partial).
5. **`SupportTicket` (`support-ticket.model.ts`):**
   - `userId`, `subject` (<=120, no line breaks), `message` (<=5000), `status` (`"open" | "in_progress" | "closed"`).

---

## 5. Authentication Migration Strategy

### 5.1 Critical Finding: Cookie vs Bearer Auth
- **Existing `auth.middleware.ts` (lines 8–12)** ALREADY supports **both** cookies and Bearer tokens:
  ```ts
  const bearerToken = typeof authorization === "string"
    ? authorization.match(/^Bearer\s+(.+)$/i)?.[1]
    : undefined;
  const token = req.cookies?.token || bearerToken;
  ```
- **Existing `auth.controller.ts` (`startSession`, lines 130–139)** currently sets the `httpOnly` cookie `"token"` and returns `{ user: publicUser(user) }`, omitting the JWT from JSON. Additionally, `backend/test/api.test.ts` (line 376) asserts that default `/api/auth/login` JSON does not contain the cookie token.
- **Why browser cookie auth fails in React Native:** Android `OkHttp`/`fetch` does not guarantee persistent `httpOnly` cookie storage across cold app restarts, and `httpOnly` `Set-Cookie` headers are restricted from JavaScript extraction across Android/Hermes runtime versions.

### 5.2 Chosen Strategy (Zero Web Regression)
1. **Minimal Opt-In Backend Change (`auth.controller.ts`):**
   - When a client sends `X-Client-Type: mobile` header on `POST /api/auth/login` or `POST /api/auth/google`, `startSession(user, res, ...)` includes `token` (the signed 24h JWT) and `expiresIn: 86400` in the JSON payload in addition to setting the cookie.
   - Standard web requests (without `X-Client-Type: mobile`) keep the exact existing response shape `{ success, message, user }`, so **existing web frontend and all `api.test.ts` tests remain 100% untouched and passing**.
2. **Encrypted Native Storage (`expo-secure-store`):**
   - Store the JWT exclusively in `expo-secure-store` (backed by Android Keystore AES encryption on API 23+, fully compatible with Android 8 / API 26+).
   - Never store tokens in `AsyncStorage` or `MMKV` unencrypted storage.
   - Store only non-sensitive cached display hints if needed, or rehydrate `user` via `GET /api/auth/me` on cold launch.
3. **Centralized Request/Response Interceptors (`mobile/services/api.ts`):**
   - Attach `Authorization: Bearer <token>` from an in-memory mirror synced with `SecureStore` on every request.
   - On `401` responses (expired 24h JWT or invalidated `tokenVersion` after password reset), clear `SecureStore`, reset auth state, and redirect via Expo Router to `/(auth)/login` with an explanatory banner.
   - On `403` with `code === "EMAIL_VERIFICATION_REQUIRED"`, route user to `/(auth)/verify-email` with resend option.
4. **Google Sign-In Migration:**
   - Use `@react-native-google-signin/google-signin` configured with `webClientId = GOOGLE_WEB_CLIENT_ID` (loaded dynamically from `GET /api/config/public` or `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` fallback).
   - Register the Android app's package name (`com.notesplatform.mobile`) + debug/release SHA-1 fingerprints as an Android OAuth client in the same Google Cloud project so Play Services issues a valid `idToken` targeting the Web Client ID, verified unmodified by `POST /api/auth/google`.
5. **Email Verification & Password Reset Deep Links:**
   - Configure Expo Router deep linking scheme (`notesplatform://`) and Android App Links (`intentFilters` in `app.json`) for `/verify-email` and `/reset-password`, **plus** manual 64-hex token input fallback so users can verify/reset seamlessly even if an email client strips fragment hashes (`#token=...`).

---

## 6. Payment Migration Strategy (Razorpay)

1. **Native Checkout SDK (`react-native-razorpay`):**
   - Replace web `<script src="https://checkout.razorpay.com/v1/checkout.js">` with native `RazorpayCheckout.open(options)` (`com.razorpay:checkout` Android AAR), supporting UPI Intent apps (GPay/PhonePe/Paytm), Cards, Netbanking, and Wallets.
   - Requires an **Expo Development Build** (`npx expo prebuild` / EAS Build); cannot run in Expo Go.
2. **Idempotent, Server-Priced Flow (Preserving Exact Backend Security):**
   - Generate UUID v4 `Idempotency-Key` (`expo-crypto` `Crypto.randomUUID()`) per purchase attempt.
   - `POST /api/buyer/notes/:noteId/checkout` with optional `{ promoCode }`:
     - If `data.purchased === true` (free note or 100% promo), unlock immediately without calling Razorpay.
     - Otherwise, receive `{ orderId, razorpayOrderId, keyId, amount, currency, noteTitle }` from backend. Never compute or override `amount` on mobile. Never ship `RAZORPAY_KEY_SECRET` or `RAZORPAY_WEBHOOK_SECRET` in mobile env.
   - Open `RazorpayCheckout.open({ key: keyId, amount, currency, name: 'Notes Platform', description: noteTitle, order_id: razorpayOrderId, prefill: { name, email }, theme: { color: '#FF702E' } })`.
   - On native success callback, immediately send `{ razorpayOrderId, razorpayPaymentId, razorpaySignature }` to `POST /api/buyer/checkout/verify`.
   - **Never trust client success alone:** only unlock download/viewer when backend responds `status === "completed"` or polling `GET /api/buyer/orders` (which invokes backend `reconcilePendingOrders`) confirms `order.status === "completed"`.
   - Handle Razorpay error codes cleanly: user dismissal/cancellation (`code: 0` / `PAYMENT_CANCELLED`), network interruption (retry verification / poll orders to prevent duplicate payments), and backend `409` promo/active-checkout conflicts.
3. **ProGuard Rules for Release APK/AAB:**
   - Include Razorpay ProGuard keep rules via custom config plugin or `expo-build-properties` `extraProguardRules` so R8 minification does not strip `com.razorpay.**` callbacks.

---

## 7. File Upload & Download Migration Strategy

### 7.1 Seller Raw Binary Uploads (Avoiding Memory Bloat)
- **Backend Constraint:** `seller.routes.ts` and `app.ts` do **not** accept `multipart/form-data`. They expect **raw binary bodies** on `PUT`:
  - Main PDF (`/api/seller/notes/:noteId/file`): `Content-Type: application/pdf`, max `10 MB`.
  - Demo PDF (`/api/seller/notes/:noteId/demo-file`): `Content-Type: application/pdf`, 1–5 pages, max `10 MB`.
  - Cover Image (`/api/seller/notes/:noteId/cover`): `Content-Type: image/jpeg | image/png | image/webp`, max `5 MB`.
- **Android Native Implementation:**
  - Pick PDFs via `expo-document-picker` (`type: 'application/pdf'`, `copyToCacheDirectory: true` so `content://` URIs from Android SAF become readable local file URIs without needing `READ_EXTERNAL_STORAGE` on Android 8–16).
  - Pick cover images via `expo-image-picker` (`mediaTypes: ['images']`, validating `<= 5 MB` and `jpg/png/webp`).
  - Upload via `expo-file-system` (`FileSystem.uploadAsync` / `createUploadTask` with `uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT`, `httpMethod: 'PUT'`, `headers: { Authorization: 'Bearer ...', 'Content-Type': ... }`).
  - **Why this satisfies Section 5C & 8:** Android native `OkHttp` / `HttpURLConnection` streams bytes straight from the file descriptor to the network socket without loading a 10 MB PDF into the JS heap, and supports native upload progress callbacks (`createUploadTask`).
  - Preserve draft retry semantics: if metadata succeeds (`POST /api/seller/notes`) and PDF upload fails, retain `draftNoteId` in state so retrying calls `PATCH` + `PUT` on the existing draft rather than creating orphaned drafts.

### 7.2 Buyer Watermarked PDF Streaming, Offline Storage & Sharing
- **Protected Offline PDFs (`GET /api/notes/offline-download/:noteId`) & Free Demos (`GET /api/buyer/notes/:noteId/demo-preview`):**
  - Download directly to disk via `expo-file-system` (`FileSystem.createDownloadResumable` with `Authorization: Bearer <token>` and `Accept: application/pdf`) into app-private directory `${FileSystem.documentDirectory}offline-vault/` (for purchased notes) or `${FileSystem.cacheDirectory}demo-previews/` (for demos).
  - Track download progress (`0–100%`) without buffering entire files in JS memory.
  - Validate first 1 KB bytes of the saved file contain `%PDF-` (matching `pdfValidation.js`) before opening; on HTTP 401/403/502/504, delete partial temp file and surface the parsed JSON error message.
  - Maintain a lightweight SQLite / JSON index of offline-downloaded notes (`noteId`, `title`, `localUri`, `fileSize`, `savedAt`) so buyers can open purchased notes with zero network connectivity and delete cached PDFs to reclaim storage.
- **Direct Cloudinary Signed Download / Native Android Share:**
  - For seller PDF preview (`GET /api/seller/notes/:noteId/file`) or explicit share/export where permitted, download via authenticated `FileSystem.downloadAsync` (following the `302` Cloudinary signed redirect) and open in the in-app PDF viewer or share sheet (`expo-sharing`, using Android `FileProvider` — zero external storage permission needed).

### 7.3 Native PDF Viewer Strategy (Android 8–16 Compatibility Check)
- **Requirement:** Zoom in/out, vertical page scroll, page counter/jump, loading indicator, corrupt/unavailable PDF error recovery, offline file support, Android 8 (API 26) through Android 16 (including **16 KB memory page-size** mandate on Android 15+/Google Play).
- **Recommended Solution & Verification Gate:**
  - Primary candidate: **`react-native-pdf`** (`v7.x`) + **`react-native-blob-util`** + **`@config-plugins/react-native-pdf`** + **`@config-plugins/react-native-blob-util`**, reading local cached `file://` URIs from `expo-file-system`.
  - **CRITICAL 16 KB Page-Size Risk (Android 15/16):** Older `react-native-pdf` builds bundle `PdfiumAndroid` (`libpdfiumandroid.so`) with 4 KB ELF alignment, which crashes on 16 KB devices (`UnsatisfiedLinkError`) and fails Google Play validation. During Phase 8 & 15, we MUST inspect the compiled APK/AAB `.so` alignments (`16384` bytes). If `react-native-pdf`'s bundled `PdfiumAndroid` fails 16 KB alignment, swap to **`react-native-better-pdf`** (Nitro-based, 16 KB aligned) or a lightweight custom Expo Module wrapping Android's built-in `android.graphics.pdf.PdfRenderer` (available natively since API 21, zero external `.so` files, 100% 16 KB compliant).

---

## 8. Component & Business Logic Migration Matrix

### 8.1 Reusable / Directly Portable (with TypeScript Conversion)
| Web Source | Mobile Target | Notes |
| --- | --- | --- |
| `frontend/src/api/money.js` | `mobile/utils/money.ts` | `parseInrToPaise`, `formatInrFromPaise` (integer paise math, INR formatting — check Android Hermes `Intl.NumberFormat('en-IN')` ICU support on API 26; include clean fallback formatter if Intl `en-IN` omits symbol on stripped locales). |
| `frontend/src/services/pdfValidation.js` | `mobile/utils/pdfValidation.ts` | `%PDF-` header check + JSON/text error extraction adapted to `expo-file-system` file head read. |
| `frontend/src/api/base.js`, `auth.js`, `buyer.js`, `seller.js`, `publicConfig.js` | `mobile/services/api.ts`, `authService.ts`, `buyerService.ts`, `sellerService.ts`, `configService.ts` | Endpoint paths, query params, payloads, and validation error handling preserved 1:1; transport adapted to Bearer auth + `AbortController`. |
| `frontend/src/context/AuthContext.jsx` | `mobile/context/AuthContext.tsx` | Same state shape (`user`, `loading`, `register`, `login`, `loginWithGoogle`, `logout`, `updateUser`), backed by `expo-secure-store`. |
| `frontend/src/hooks/useTheme.js` | `mobile/context/ThemeContext.tsx` | Dark (`#071c17`) / Light (`#f5f1e7`) preference persisted via `expo-secure-store` or `AsyncStorage` (non-sensitive UI pref). |
| Form validation & filter/sort logic in `BuyerNotes.jsx`, `SellerNotes.jsx` | `mobile/utils/validation.ts`, `mobile/utils/catalog.ts` | Pure TypeScript functions for category filtering, search, sorting, promo preview calculation, username/email/password checks. |

### 8.2 Must Be Rewritten as Native React Native Components
| Web Component / Page | Mobile Replacement | Key Migration Changes |
| --- | --- | --- |
| `App.jsx` (`react-router-dom`) | `mobile/app/_layout.tsx` + Expo Router groups | Native stack + bottom tabs (`(tabs)`, `(auth)`, `notes/`, `payment/`, `seller/`), auth & role route guards, hardware back handling. |
| `Login`, `Register`, `ForgotPassword`, `ResetPassword`, `VerifyEmail` | `mobile/app/(auth)/*.tsx` | Native `TextInput`, `KeyboardAvoidingView`, `Pressable`, password visibility toggle, native `GoogleSignInButton`, token deep link / manual paste support. |
| `GoogleSignInButton.jsx` | `mobile/components/GoogleSignInButton.tsx` | Replace GSI web `<script>` with `@react-native-google-signin/google-signin`. |
| `BookCover.jsx` | `mobile/components/BookCover.tsx` | `expo-image` with disk/memory caching + generated Forest-Orange gradient placeholder + PDF/fileSize pill badges. |
| `DashboardTopbar.jsx` + Sidebars (`BuyerLayout`, `SellerLayout`) | Bottom Tab Navigator + native `Stack` headers | Replace desktop sidebar/hover dropdowns with Android Material bottom tabs, sticky search bar, and Profile tab. |
| `BuyerOverview`, `BuyerNotes`, `BuyerPurchaseHistory`, `BuyerSettings`, `BuyerSupport` | `(tabs)/index.tsx`, `marketplace.tsx`, `library.tsx`, `profile.tsx`, `buyer/purchases.tsx`, `buyer/support.tsx`, `notes/[id].tsx` | Virtualized `FlatList` grids/cards, native horizontal category `ScrollView` chips, native sorting bottom sheet/modal, mobile-friendly Order Cards instead of `900px`-wide HTML tables. |
| `ProtectedPdfReader`, `PdfViewer`, `DemoPdfViewer` | `mobile/components/NativePdfViewer.tsx` + `notes/reader.tsx` | Replace `react-pdf` + IndexedDB (`localforage`) with native PDF viewer + `expo-file-system` offline vault, pinch-to-zoom, page indicator, network/corrupt retry state. |
| `BuyerNotes.jsx` Razorpay flow | `mobile/app/payment/checkout.tsx` & `success.tsx` | Replace `checkout.js` modal with `react-native-razorpay` native SDK + dedicated Checkout Summary (promo entry, original vs discounted price) & Verified Success screen. |
| `SellerOverview`, `SellerNotes`, `SellerOrders`, `SellerPayments`, `SellerSettings` | `mobile/app/seller/*` (or role-switched `(seller)` tab group) | Mobile-first cards for Orders/Payments, dedicated Note Create/Upload (`notes/upload.tsx`) & Edit (`notes/edit.tsx`) screens with `expo-document-picker` & `expo-image-picker` + live preview card. |
| `WhatsAppSupportWidget.jsx` | Support action in Profile / Support screen | Uses `Linking.openURL('https://wa.me/...')` when `whatsappSupportPhone` is configured. |

---

## 9. Required Mobile Dependencies

### 9.1 Core Expo & Navigation
- `expo` (Latest stable SDK — SDK 55/56/57+ matching React 19 / RN 0.8x; verify exact compatible versions with `npx expo install`)
- `expo-router`, `expo-linking`, `expo-constants`, `expo-status-bar`, `expo-system-ui`
- `react-native-safe-area-context`, `react-native-screens`, `react-native-gesture-handler`, `react-native-reanimated`
- `@expo/vector-icons` (Ionicons / MaterialCommunityIcons / MaterialIcons replacing web `Material Symbols Outlined`)
- `@expo-google-fonts/manrope`, `@expo-google-fonts/inter`, `expo-font`, `expo-splash-screen`

### 9.2 Security, Auth, Network & Storage
- `expo-secure-store` (Encrypted JWT storage via Android Keystore)
- `@react-native-async-storage/async-storage` (Non-sensitive UI theme & offline index metadata only)
- `@react-native-google-signin/google-signin` (Native Google ID Token for `POST /api/auth/google`)
- `@react-native-community/netinfo` (Offline detection, retry prompts, offline-only vault banner)
- `expo-crypto` (`Crypto.randomUUID()` for checkout `Idempotency-Key` without browser `window.crypto` polyfill issues)

### 9.3 Media, Documents, PDF & Sharing
- `expo-image` (Memory-efficient cover image caching on low-RAM Android devices)
- `expo-document-picker` (SAF PDF picker compatible with Android 8–16 without broad storage permissions)
- `expo-image-picker` (Cover image selection JPG/PNG/WebP)
- `expo-file-system` (Native streaming `uploadAsync` & `createDownloadResumable` + offline vault management)
- `expo-sharing` (Native Android share sheet via `FileProvider`)
- `react-native-pdf` + `react-native-blob-util` + `@config-plugins/react-native-pdf` + `@config-plugins/react-native-blob-util` *(subject to 16 KB `.so` verification in Phase 8/15, with `react-native-better-pdf` or Android `PdfRenderer` Expo module as fallback)*

### 9.4 Payments, Notifications & Build
- `react-native-razorpay` (Native Android Razorpay Checkout)
- `expo-notifications` + `expo-device` (Android 8+ Notification Channels, local alerts, FCM push readiness)
- `expo-build-properties` (Enforce `minSdkVersion: 26`, target/compile SDK, NDK, ProGuard rules)

---

## 10. Potential Compatibility Issues & Mitigations

| Risk Area | Root Cause | Mitigation |
| --- | --- | --- |
| **16 KB Memory Page Sizes (Android 15/16 & Play Store)** | `react-native-pdf` relies on `PdfiumAndroid` `.so` binaries; older builds are 4 KB aligned and crash or get rejected on Android 15+ devices. | Enforce AGP 8.5.1+ / NDK r27+ via `expo-build-properties`; verify `.so` ELF alignment (`16384`) on the built APK/AAB; upgrade `react-native-pdf` to `7.x` or switch to `react-native-better-pdf` / native Android `PdfRenderer` if unaligned. |
| **Expo Go Incompatibility** | `react-native-razorpay`, `react-native-pdf`, `@react-native-google-signin/google-signin`, and remote `expo-notifications` require custom native code. | Use **Expo Development Builds** (`npx expo prebuild` / `npx expo run:android` / EAS `development` profile), never Expo Go. |
| **Android 8 (API 26) Notification Channels** | Android 8+ silently drops notifications without a registered `NotificationChannel`. | Call `Notifications.setNotificationChannelAsync(...)` on app startup for `orders`, `notes`, and `general` channels before any notification fires; request `POST_NOTIFICATIONS` at runtime only on API 33+. |
| **Android 8–12 vs 13+ Storage Permissions** | Scoped Storage changed in Android 10/11/13 (`READ_EXTERNAL_STORAGE` deprecated for `READ_MEDIA_*`), while Android 8–9 used legacy external storage. | Avoid requesting `WRITE_EXTERNAL_STORAGE` / `READ_EXTERNAL_STORAGE` altogether by using Android Storage Access Framework (`expo-document-picker`) and app-private `FileSystem.documentDirectory` + `expo-sharing`. |
| **Backend `httpOnly` Cookie Auth vs Mobile** | `startSession()` currently omits JWT from JSON and uses `httpOnly` cookies; `api.test.ts` asserts default JSON omits the token. | Add opt-in `X-Client-Type: mobile` check in `auth.controller.ts` returning `token` in JSON; store in `expo-secure-store`; send `Authorization: Bearer <token>` (already supported in `auth.middleware.ts`). |
| **Google Sign-In SHA-1 / Web Client ID Mismatch** | Android Play Services returns `DEVELOPER_ERROR` (`10`) or `idToken: null` if debug/release/Play-Signing SHA-1 isn't in Google Cloud or `webClientId` is omitted. | Register both debug keystore SHA-1 and EAS/Play App Signing SHA-1 in Google Cloud Android OAuth client while passing the Web Client ID (`EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`) to `GoogleSignin.configure({ webClientId })`. |
| **Local HTTP Backend on Android 9+ (API 28+)** | Android blocks cleartext `http://` traffic by default (and emulator localhost is `10.0.2.2`, not `127.0.0.1`). | Use `usesCleartextTraffic: true` ONLY in development build config (or `network_security_config.xml` scoped to `10.0.2.2` / LAN IP) and enforce strict HTTPS in production builds. |
| **Low-End Android RAM Limits (PDF & Images)** | Rendering multi-page PDFs or large uncached covers can cause OOM on 2–3 GB RAM Android 8–10 devices. | Stream uploads/downloads via `expo-file-system` (zero JS ArrayBuffer/Base64 copies), use `expo-image` with downscaled decoding, virtualize lists with `FlatList` (`windowSize`, `removeClippedSubviews`), and render PDF pages lazily in native viewer. |
| **Local Environment Tooling Gap** | Machine has Java 21 + Android SDK (`android-37.0`, `build-tools 36.0.0`), but **no Android 8.0 (API 26) system image/AVD** is currently installed locally, and `eas-cli` availability is unverified. | Install `system-images;android-26;google_apis;x86_64` via Android `sdkmanager` (or verify on physical Android 8 device / cloud device farm) before certifying API 26 runtime compatibility. |
| **Baseline Repo Observations** | Working tree currently has uncommitted modifications in `backend/src/features/buyer/{demo.controller.ts, notes-download.controller.ts, services/watermark.service.ts}` and untracked `backend/k6/`. Web `frontend` lint currently has 11 pre-existing ESLint errors. | Leave `frontend/` and unrelated `backend/` changes undisturbed; isolate all mobile work inside `notes-platform/mobile/` and only make the minimal backward-compatible `X-Client-Type: mobile` addition (and optional push token endpoint) in `backend/`. |

---

## 11. Proposed Mobile Application Architecture (`notes-app/mobile/`)

Adapted to match the confirmed workspace-root folder (`c:\Users\rp512\OneDrive\Desktop\notes-app\mobile\`, sibling to `notes-platform/`) and the verified NoteVault features (including Buyer + Seller Studio roles and Demo/Offline PDF flows):

```text
notes-app/
├── notes-platform/
│   ├── backend/                 # Existing Fastify API (minimal opt-in mobile bearer support)
│   ├── frontend/                # Existing React web app (untouched)
│   └── MOBILE_MIGRATION_PLAN.md # This blueprint
└── mobile/                      # New Expo + TypeScript Android application
    ├── app.config.ts            # Expo dynamic config, minSdkVersion: 26, conditional dev HTTP cleartext
    ├── app.json                 # Android 8+ (API 26) properties, permissions, ProGuard, deep links
    ├── eas.json                 # development, preview (APK), production (AAB) profiles
    ├── .env.example             # EXPO_PUBLIC_API_URL, EXPO_PUBLIC_RAZORPAY_KEY_ID, EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID
    ├── package.json
    ├── tsconfig.json
    ├── eslint.config.js
    ├── app/
    │   ├── _layout.tsx          # Root Providers (Auth, BuyerData, Theme, Network), Fonts, Route Guard, Channels
    │   ├── index.tsx            # Entry route redirecting cleanly via AuthContext role state
    │   ├── +not-found.tsx
    │   ├── (auth)/
    │   │   ├── _layout.tsx
    │   │   ├── login.tsx        # Email/password + native Google Sign-In
    │   │   ├── register.tsx     # Buyer signup + verification notice/resend
    │   │   ├── verify-email.tsx # Deep-link & manual token verification + resend
    │   │   ├── forgot-password.tsx
    │   │   └── reset-password.tsx
    │   ├── (tabs)/              # Buyer Bottom Tabs (visible when role === "buyer")
    │   │   ├── _layout.tsx
    │   │   ├── index.tsx        # Buyer Home / Dashboard (Hero, stats, featured & recent activity/notes)
    │   │   ├── marketplace.tsx  # Full catalog: search, subject chips, sort modal, offline ready badge
    │   │   ├── library.tsx      # Purchased notes + Offline Vault manager (downloaded size, share, remove cache)
    │   │   └── profile.tsx      # Profile edit, Theme & Notification toggles, Vault size, Support, Logout
    │   ├── notes/
    │   │   ├── [id].tsx         # Note details, seller info, promo input, Demo preview CTA, Buy/Offline CTA
    │   │   ├── reader.tsx       # Native PDF viewer (Purchased offline vault, Free demo preview, Seller preview)
    │   │   ├── upload.tsx       # Seller: create/publish note + cover image + main PDF + demo PDF
    │   │   └── edit.tsx         # Seller: edit metadata, promo, cover image/PDF replacement (respecting price lock)
    │   ├── payment/
    │   │   ├── checkout.tsx     # Pre-checkout summary, promo code check, Razorpay native launch & verify
    │   │   └── success.tsx      # Verified purchase receipt & immediate "Read PDF Now" action
    │   ├── buyer/
    │   │   ├── purchases.tsx    # Order & payment history (status filters, pagination, expandable details)
    │   │   └── support.tsx      # Support ticket form + WhatsApp chat launcher
    │   └── admin/               # Seller Studio ("Admin" management screens, guarded for role === "seller")
    │       ├── _layout.tsx      # Seller guard + bottom tabs
    │       ├── index.tsx        # Seller Overview (metrics, recent orders, recent notes)
    │       ├── notes.tsx        # Seller Notes list (drafts, published, archived, edit/delete/preview)
    │       ├── orders.tsx       # Sales & Orders filtered by All / Pending / Completed / Cancelled
    │       ├── payments.tsx     # Paginated Payments & Payouts ledger + summary
    │       └── settings.tsx     # Seller profile, support ticket, WhatsApp link, theme toggle, logout
    ├── components/              # AppButton, AppInput, BookCover, BrandHeader, FeedbackStates, GoogleSignInButton,
    │                            # NativePdfViewer, NoteCard, OfflineBanner, ScreenContainer, StatusBadge
    ├── config/                  # env.ts (API URL normalization & public env flags)
    ├── constants/               # app.ts (Storage keys, file size limits, notification channels, timeouts)
    ├── context/                 # AuthContext, BuyerDataContext, ThemeContext, NetworkContext
    ├── hooks/                   # useBackHandler, useDebounce, useOfflineVault
    ├── services/                # api.ts, authService.ts, configService.ts, buyerService.ts, sellerService.ts,
    │                            # pdfVaultService.ts, paymentService.ts, notificationService.ts, storage.ts
    ├── theme/                   # tokens.ts (NoteVault Forest/Orange dark & light tokens, typography, spacing)
    ├── types/                   # api.ts, react-native-razorpay.d.ts
    └── utils/                   # catalog.ts, formatters.ts, money.ts, validation.ts
```

---

## 12. Screen-by-Screen & Phased Migration Roadmap

### Execution Order (Strictly Phased)

1. **Phase 1 & 2 — Analysis & Plan (Current):** Complete source audit and `MOBILE_MIGRATION_PLAN.md`.
2. **Phase 3 — Expo + TypeScript Project Setup:** Initialize `notes-platform/mobile/` with Expo SDK + TypeScript strict mode, Expo Router, `expo-build-properties` (`minSdkVersion: 26`), `.env.example`, `eas.json`, ESLint + `tsc` verification.
3. **Phase 4 — Theme & Reusable UI Components:** Implement NoteVault Forest/Burnt-Orange dark & light theme (`theme/`), `Manrope`/`Inter` fonts, safe-area wrappers, `Button`, `Input`, `BookCover`, `NoteCard`, `StatusBadge`, `SkeletonLoader`, `EmptyState`, `ErrorBanner`, `ConfirmDialog`.
4. **Phase 5 — Authentication Migration:** Implement opt-in `X-Client-Type: mobile` bearer token issuance in `backend/src/features/auth/auth.controller.ts` (preserving web cookie tests), `SecureStore` session vault, `AuthContext`, Login, Register, Verify Email, Forgot/Reset Password, native Google Sign-In, role-based route protection (`buyer` vs `seller`).
5. **Phase 6 — Dashboard Migration:** Implement Buyer Home (`(tabs)/index.tsx`) with stats (purchased count, catalog count, recent activity, featured note) and Seller Studio Overview (`admin/index.tsx`).
6. **Phase 7 — Marketplace Migration:** Implement `(tabs)/marketplace.tsx` with search, subject chips, sort modal, pull-to-refresh, promo preview, and quick actions.
7. **Phase 8 — Note Details & Native PDF Viewer:** Implement `notes/[id].tsx`, `notes/reader.tsx`, `pdfVaultService.ts` (streaming download to `documentDirectory`, `%PDF-` verification, progress indicator, corrupt/network error recovery, offline cache), and Demo PDF preview flow.
8. **Phase 9 — Notes Upload & Edit (Seller):** Implement `notes/upload.tsx` and `notes/edit.tsx` using `expo-document-picker` + `expo-image-picker` + `FileSystem.uploadAsync` (`BINARY_CONTENT`) with progress bars, draft retry preservation, cover image management, and 1–5 page demo PDF upload.
9. **Phase 10 — My Library, Purchase History & Profile:** Implement `(tabs)/library.tsx` (purchased notes + offline storage usage + clear cache), `buyer/purchases.tsx` (filters, pagination, order reconciliation), `(tabs)/profile.tsx`, and `buyer/support.tsx` (+ WhatsApp launcher).
10. **Phase 11 — Razorpay Native Payment Integration:** Implement `payment/checkout.tsx` and `payment/success.tsx` using `react-native-razorpay`, UUID idempotency keys, free-note/100%-promo bypass, server signature verification (`POST /api/buyer/checkout/verify`), polling reconciliation fallback, and duplicate-tap lock.
11. **Phase 12 — Seller / Admin Functionality:** Complete `admin/notes.tsx`, `admin/orders.tsx`, `admin/payments.tsx`, `admin/settings.tsx` with strict `role === "seller"` guard and ProGuard/API verification.
12. **Phase 13 — Android Native Integrations & Push Notifications:** Implement system hardware back button guards (PDF reader, checkout), native Share (`expo-sharing`), `NetInfo` offline banner, deep linking, and `expo-notifications` (Android 8+ channels, runtime API 33+ permissions, local purchase/download alerts + optional remote push token endpoint documentation/integration).
13. **Phase 14 — Performance Optimization:** Audit `FlatList` (`keyExtractor`, `memo`, `removeClippedSubviews`), `expo-image` caching, abortable requests on screen unmount, memory-safe PDF cleanup, and bundle size check.
14. **Phase 15 — Testing, API 26 Verification & APK/AAB Builds:** Run `tsc --noEmit`, ESLint, `npx expo prebuild` Manifest/Gradle audit (`minSdkVersion 26`, ProGuard, blocked permissions, 16 KB `.so` alignment), backend test suite verification, end-to-end Android 8 (API 26) & recent Android emulator/device testing, and generate Dev APK / Prod APK / Prod AAB + Play Store checklist.

---

## 13. Build, Android 8 Verification & Deployment Instructions

1. **Prebuild & Native Inspection (Clean):**
   - `npx expo prebuild --platform android --clean --no-install`
   - Verified in `mobile/android/gradle.properties`: `android.minSdkVersion=26`, `android.enableMinifyInReleaseBuilds=true`, `android.enableShrinkResourcesInReleaseBuilds=true`, `edgeToEdgeEnabled=true`.
   - Verified in `mobile/android/app/src/main/AndroidManifest.xml`: `CAMERA`, `RECORD_AUDIO`, `READ_EXTERNAL_STORAGE`, and `WRITE_EXTERNAL_STORAGE` stripped via `tools:node="remove"`; `notesplatform://` deep links and `orders` notification channel configured.
   - Verified in `mobile/android/app/proguard-rules.pro`: Razorpay keep rules applied.
2. **Environment Configuration (`mobile/.env`):**
   - Set `EXPO_PUBLIC_API_URL` (e.g. `https://api.yourdomain.com/api` or local emulator URL `http://10.0.2.2:5000/api`), `EXPO_PUBLIC_RAZORPAY_KEY_ID`, and `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`.
   - Note: `app.config.ts` sets `usesCleartextTraffic: true` ONLY when `EXPO_PUBLIC_API_URL` begins with `http://`.
3. **EAS Cloud / Local Native Builds:**
   - **Development Client APK (required for testing Google Sign-In, Razorpay SDK, and `react-native-pdf` on emulator/device):**
     `npx eas-cli@latest build --platform android --profile development`
   - **Preview Release APK (QA testing):**
     `npx eas-cli@latest build --platform android --profile preview`
   - **Production AAB (Google Play Store):**
     `npx eas-cli@latest build --platform android --profile production`
   - **Local Gradle APK (once Android SDK platform/NDK & Gradle caches are synced online):**
     `npx expo prebuild --platform android --clean` then `cd android && ./gradlew assembleDebug` (or `bundleRelease` with production keystore).
4. **Remaining Target-Runtime Verification Before Play Release:**
   - Install Android 8.0 (API 26) emulator system image (`system-images;android-26;google_apis;x86_64`) or attach a physical Android 8.0+ device via USB debugging and test full auth, Razorpay test-mode purchase verification, document/image uploads, and PDF zoom/scroll.
   - Inspect built APK/AAB native `.so` alignment (`16 KB` page alignment check for `io.legere:pdfiumandroid` on Android 15/16 devices using Android Studio APK Analyzer or `zipalign -c -P 16 4`).
   - Add debug & Play App Signing SHA-1 fingerprints to Google Cloud Console for Android OAuth Sign-In.
   - Optional future backend enhancement (not required for current migration): add `POST /api/auth/push-token` if server-initiated remote push notifications via Expo Push API are added later.
