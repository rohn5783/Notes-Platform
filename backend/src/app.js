import express from "express";
import { createApiRateLimit } from "../middleware/redis-rate-limit.js";
const app = express();

const limiter = createApiRateLimit("global-api", {
  windowMs: 15 * 60 * 1000,
  limit: 100,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { success: false, message: "Too many requests. Try again later." },
});

app.use(limiter);

import cookieParser from "cookie-parser";
import cors from "cors";
import authRouter from "../routes/auth.routes.js";
import sellerRouter from "../routes/seller.routes.js";
import buyerRouter from "../routes/buyer.routes.js";
import { razorpayWebhook } from "../controllers/buyer.controller.js";

const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS ?? 0);

if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0) {
  throw new Error("TRUST_PROXY_HOPS must be a non-negative integer.");
}

app.set("trust proxy", trustProxyHops);

app.use(
  cors({
    origin: process.env.CLIENT_ORIGIN || "http://localhost:5173",
    credentials: true,
  }),
);
app.post(
  "/api/webhooks/razorpay",
  express.raw({ type: "application/json", limit: "1mb" }),
  razorpayWebhook,
);
app.use(express.json({ limit: "16kb" }));
app.use(express.urlencoded({ extended: false, limit: "4kb" }));
app.use(cookieParser());

app.use("/api", (req, res, next) => {
  const startedAt = process.hrtime.bigint();

  res.on("finish", () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    const path = `${req.baseUrl}${req.path}`;
    console.log(
      `[API] ${new Date().toISOString()} ${req.method} ${path} ${res.statusCode} ${durationMs.toFixed(1)}ms`,
    );
  });

  next();
});

app.get("/api/ping", (_req, res) => {
  return res.status(200).json({ status: "Server is awake!" });
});

app.get("/api/config/public", (_req, res) => {
  const configuredPhone = process.env.WHATSAPP_SUPPORT_PHONE ?? "";
  const phoneNumber = configuredPhone.replace(/\D/g, "");
  const validPhoneNumber = /^\d{7,15}$/.test(phoneNumber) ? phoneNumber : "";

  return res.json({
    whatsappSupportPhone: validPhoneNumber,
    googleClientId: process.env.GOOGLE_CLIENT_ID ?? "",
  });
});

app.use("/api/auth", authRouter);
app.use("/api/buyer", buyerRouter);
app.use("/api/seller", sellerRouter);

app.get("/", (req, res) => {
  res.json({ message: "API is running" });
});

app.use((error, _req, res, next) => {
  if (res.headersSent) return next(error);
  const status = Number.isInteger(error.status) ? error.status : 500;
  if (status >= 500) console.error("Unhandled API error:", error.message);
  return res.status(status).json({
    success: false,
    message:
      status === 413
        ? "Request is too large. PDF files must be 10 MB or smaller."
        : status >= 500
          ? "The server could not complete the request."
          : "The request could not be processed.",
  });
});

export default app;
