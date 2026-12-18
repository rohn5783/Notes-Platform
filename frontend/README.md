# Notes Platform frontend

The frontend is a React application built with Vite. For complete product
documentation, environment setup, dashboard flows, and deployment instructions,
see the [project README](../README.md).

## Frontend commands

```sh
npm install
npm run dev
npm run build
npm run lint
```

The Vite development server proxies `/api` requests to `http://localhost:3000`.
Configure the backend before using authenticated features.

## WhatsApp support widget

Set `WHATSAPP_SUPPORT_PHONE` in the backend environment to the support number
with its country code (for example, `919876543210`). The backend exposes this
public number through `/api/config/public`; the frontend does not need its own
environment variable. The floating click-to-chat widget is hidden when the
number is missing or invalid and opens a standard `wa.me` link in a new tab.

Google sign-in uses the public client ID returned by `/api/config/public`. Set
`GOOGLE_WEB_CLIENT_ID` in the backend environment; do not put a Google client secret
in a `VITE_` variable or frontend environment file.
