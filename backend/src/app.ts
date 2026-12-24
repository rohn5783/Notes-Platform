import Fastify from "fastify";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { promisify } from "node:util";
import mongoose from "mongoose";
import cors from "@fastify/cors";
import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import authRoutes from "./features/auth/auth.routes.js";
import buyerRoutes from "./features/buyer/buyer.routes.js";
import sellerRoutes from "./features/seller/seller.routes.js";
import notesRoutes from "./features/notes/notes.routes.js";
import { razorpayWebhook } from "./features/buyer/buyer.controller.js";
import { createApiRateLimit, ValkeyRateLimitStore } from "./middleware/valkey-rate-limit.js";

const gzipAsync = promisify(zlib.gzip);
const brotliAsync = promisify(zlib.brotliCompress);

function parseAllowedOrigins(rawOrigin?: string) {
  const configured = (rawOrigin || "http://localhost:5173")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
  return configured.length <= 1 ? configured[0] || "http://localhost:5173" : configured;
}

const trustProxyHops = Number(process.env.TRUST_PROXY_HOPS ?? 0);
if (!Number.isInteger(trustProxyHops) || trustProxyHops < 0) {
  throw new Error("TRUST_PROXY_HOPS must be a non-negative integer.");
}

const app = Fastify({
  trustProxy: trustProxyHops > 0
    ? (_address: string, hop: number) => hop <= trustProxyHops
    : false,
  bodyLimit: 16 * 1024,
  logger: false,
});

app.decorateRequest("requestId", "");
app.decorateRequest("userId", null);
app.decorateRequest("userRole", null);
app.decorateRequest("emailVerified", false);
app.decorateRequest("user", null);

app.addHook("onRequest", async (request, reply) => {
  const suppliedId = request.headers["x-request-id"];
  request.requestId = typeof suppliedId === "string" && /^[A-Za-z0-9._:-]{1,80}$/.test(suppliedId)
    ? suppliedId
    : crypto.randomUUID();
  reply.header("X-Request-ID", request.requestId);
});

app.addHook("onResponse", async (request, reply) => {
  if (!request.url.startsWith("/api")) return;
  const startedAt = request.startTime ?? process.hrtime.bigint();
  const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
  console.log(JSON.stringify({
    level: reply.statusCode >= 500 ? "error" : "info",
    event: "http_request",
    timestamp: new Date().toISOString(),
    requestId: request.requestId,
    method: request.method,
    path: request.url,
    status: reply.statusCode,
    durationMs: Number(durationMs.toFixed(1)),
  }));
});

app.addHook("onRequest", async (request) => {
  request.startTime = process.hrtime.bigint();
});

app.register(helmet);
app.register(cors, {
  origin: parseAllowedOrigins(process.env.CLIENT_ORIGIN),
  credentials: true,
});
app.register(cookie);

app.addHook("onSend", async (request, reply, payload) => {
  if (reply.statusCode === 204 || reply.statusCode === 304) return payload;
  if (reply.hasHeader("content-encoding")) return payload;

  const contentType = String(reply.getHeader("content-type") ?? "");
  const isCompressible =
    contentType.includes("application/json") ||
    contentType.startsWith("text/");
  if (!isCompressible) return payload;

  const rawBuffer = typeof payload === "string"
    ? Buffer.from(payload, "utf8")
    : Buffer.isBuffer(payload)
      ? payload
      : null;
  if (!rawBuffer || rawBuffer.length < 1024) return payload;

  const acceptEncoding = String(request.headers["accept-encoding"] ?? "").toLowerCase();
  if (acceptEncoding.includes("br")) {
    const compressed = await brotliAsync(rawBuffer, {
      params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
    });
    reply.header("Content-Encoding", "br");
    reply.header("Vary", "Accept-Encoding");
    reply.removeHeader("content-length");
    return compressed;
  }
  if (acceptEncoding.includes("gzip")) {
    const compressed = await gzipAsync(rawBuffer, { level: 6 });
    reply.header("Content-Encoding", "gzip");
    reply.header("Vary", "Accept-Encoding");
    reply.removeHeader("content-length");
    return compressed;
  }
  return payload;
});
app.removeContentTypeParser("application/json");
app.addContentTypeParser("application/json", { parseAs: "buffer" }, (request, body, done) => {
  const rawBody = Buffer.from(body);
  request.rawBody = rawBody;
  if (rawBody.length === 0) {
    done(null, undefined);
    return;
  }
  try {
    done(null, JSON.parse(rawBody.toString("utf8")));
  } catch (error) {
    const parseError = error instanceof Error ? error : new Error("Invalid JSON body.");
    Object.assign(parseError, { statusCode: 400 });
    done(parseError, undefined);
  }
});

app.addContentTypeParser("application/pdf", { parseAs: "buffer", bodyLimit: 10 * 1024 * 1024 }, (_request, body, done) => {
  done(null, body);
});
app.addContentTypeParser(/^image\//, { parseAs: "buffer", bodyLimit: 5 * 1024 * 1024 }, (_request, body, done) => {
  done(null, body);
});
app.addContentTypeParser("application/octet-stream", { parseAs: "buffer", bodyLimit: 10 * 1024 * 1024 }, (_request, body, done) => {
  done(null, body);
});

app.register(rateLimit, {
  global: true,
  max: 100,
  timeWindow: 15 * 60 * 1000,
  skipOnError: true,
  store: ValkeyRateLimitStore,
  allowList: (request) =>
    request.url === "/api/config/public" ||
    request.url === "/api/webhooks/razorpay",
  keyGenerator: (request) => `global-api:${request.ip}`,
  errorResponseBuilder: () => ({ success: false, message: "Too many requests. Try again later." }),
});

app.get("/health", async () => ({ status: "ok" }));
app.get("/health/live", async () => ({ status: "ok" }));
app.get("/api/health", async () => ({ status: "ok" }));
app.get("/health/ready", async (_request, reply) => {
  const databaseReady = mongoose.connection.readyState === 1;
  reply.code(databaseReady ? 200 : 503);
  return {
    status: databaseReady ? "ready" : "not_ready",
    dependencies: { mongodb: databaseReady ? "up" : "down" },
  };
});
app.get("/api/ping", async () => ({ status: "Server is awake!" }));
app.get("/api/config/public", async () => {
  const configuredPhone = process.env.WHATSAPP_SUPPORT_PHONE ?? "";
  const phoneNumber = configuredPhone.replace(/\D/g, "");
  const validPhoneNumber = /^\d{7,15}$/.test(phoneNumber) ? phoneNumber : "";
  return {
    whatsappSupportPhone: validPhoneNumber,
    googleClientId: process.env.GOOGLE_CLIENT_ID ?? "",
  };
});

app.post("/api/webhooks/razorpay", {
  bodyLimit: 1024 * 1024,
  config: createApiRateLimit("razorpay-webhook", {
    windowMs: 15 * 60_000,
    limit: 1000,
    message: "Too many webhook requests.",
  }),
}, razorpayWebhook);
app.register(authRoutes, { prefix: "/api/auth" });
app.register(buyerRoutes, { prefix: "/api/buyer" });
app.register(sellerRoutes, { prefix: "/api/seller" });
app.register(notesRoutes, { prefix: "/api/notes" });
app.get("/", async () => ({ message: "API is running" }));

app.setErrorHandler((error: Error & { statusCode?: number }, request, reply) => {
  const status = Number.isInteger(error.statusCode) ? error.statusCode! : 500;
  if (status >= 500) {
    console.error(JSON.stringify({
      level: "error",
      event: "unhandled_api_error",
      requestId: request.requestId,
      status,
      message: error.message,
    }));
  }
  return reply.code(status).send({
    success: false,
    requestId: request.requestId,
    message: status === 413
      ? "The uploaded file exceeds the size limit for this file type."
      : status >= 500
        ? "The server could not complete the request."
        : "The request could not be processed.",
  });
});

export default app;
