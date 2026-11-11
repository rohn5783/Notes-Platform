import express from "express";
import crypto from "node:crypto";
import mongoose from "mongoose";
import helmet from "helmet";
import { ipKeyGenerator } from "express-rate-limit";
import { createApiRateLimit } from "../middleware/redis-rate-limit.js";
const app = express();

app.use(helmet());

app.use((req, res, next) => {
  const suppliedId = req.get("x-request-id");
  req.requestId = suppliedId && /^[A-Za-z0-9._:-]{1,80}$/.test(suppliedId)
    ? suppliedId
    : crypto.randomUUID();
  res.setHeader("X-Request-ID", req.requestId);
  next();
});

const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS ?? 0);

if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0) {
  throw new Error("TRUST_PROXY_HOPS must be a non-negative integer.");
}

app.set("trust proxy", trustProxyHops);

const limiter = createApiRateLimit("global-api", {
  windowMs: 15 * 60 * 1000,
  limit: 100,
  skip: (req) => req.path === "/api/config/public",
  standardHeaders: "draft-8",
  legacyHeaders: false,
  keyGenerator: (req) => ipKeyGenerator(req.ip ?? req.socket?.remoteAddress ?? "unknown"),
  message: { success: false, message: "Too many requests. Try again later." },
});

app.get("/health/live", (_req, res) => res.status(200).json({ status: "ok" }));
app.get("/api/health", (_req, res) => res.status(200).json({ status: "ok" }));
app.get("/health/ready", (_req, res) => {
  const databaseReady = mongoose.connection.readyState === 1;
  return res.status(databaseReady ? 200 : 503).json({
    status: databaseReady ? "ready" : "not_ready",
    dependencies: { mongodb: databaseReady ? "up" : "down" },
  });
});

app.use(limiter);

import cookieParser from "cookie-parser";
import cors from "cors";
import authRouter from "../routes/auth.routes.js";
import sellerRouter from "../routes/seller.routes.js";
import buyerRouter from "../routes/buyer.routes.js";
import notesRouter from "../routes/notes.routes.js";
import { razorpayWebhook } from "../controllers/buyer.controller.js";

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
    console.log(JSON.stringify({
      level: res.statusCode >= 500 ? "error" : "info",
      event: "http_request",
      timestamp: new Date().toISOString(),
      requestId: req.requestId,
      method: req.method,
      path,
      status: res.statusCode,
      durationMs: Number(durationMs.toFixed(1)),
    }));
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
app.use("/api/notes", notesRouter);

app.get("/", (req, res) => {
  res.json({ message: "API is running" });
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const status = Number.isInteger(error.status) ? error.status : 500;
  if (status >= 500) console.error(JSON.stringify({
    level: "error", event: "unhandled_api_error", requestId: req.requestId,
    status, message: error.message,
  }));
  return res.status(status).json({
    success: false,
    requestId: req.requestId,
    message:
      status === 413
        ? "The uploaded file exceeds the size limit for this file type."
        : status >= 500
          ? "The server could not complete the request."
          : "The request could not be processed.",
  });
});

export default app;
