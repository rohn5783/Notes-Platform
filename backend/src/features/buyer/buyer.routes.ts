import type { FastifyInstance } from "fastify";
import { authUser, requireRole, requireVerifiedEmail } from "../../middleware/auth.middleware.js";
import { createApiRateLimit } from "../../middleware/valkey-rate-limit.js";
import {
  createBuyerSupportTicket, createNoteCheckout, downloadPurchasedNote,
  getBuyerOrders, getCatalog, verifyNoteCheckout, updateBuyerProfile,
} from "./buyer.controller.js";
import { getOfflineWatermarkedPdf } from "./notes-download.controller.js";
import { getFreeDemoPreview } from "./demo.controller.js";

const limit = (name: string, windowMs: number, max: number, message: string) =>
  createApiRateLimit(name, { windowMs, limit: max, message });

export default async function buyerRoutes(app: FastifyInstance) {
  app.addHook("preHandler", authUser);
  app.addHook("preHandler", requireRole("buyer"));
  app.addHook("preHandler", requireVerifiedEmail);

  app.get("/notes", getCatalog);
  app.get("/notes/:noteId/demo-preview", getFreeDemoPreview);
  app.get("/orders", getBuyerOrders);
  app.post("/notes/:noteId/checkout", { config: limit("buyer-checkout", 15 * 60_000, 10, "Too many checkout attempts. Try again later.") }, createNoteCheckout);
  app.post("/checkout/verify", { config: limit("buyer-payment-verify", 15 * 60_000, 20, "Too many payment checks. Try again later.") }, verifyNoteCheckout);
  app.get("/notes/:noteId/file", downloadPurchasedNote);
  app.get("/notes/:noteId/offline-download", getOfflineWatermarkedPdf);
  app.patch("/profile", updateBuyerProfile);
  app.post("/support", { config: limit("buyer-support", 60 * 60_000, 5, "Too many support requests. Try again later.") }, createBuyerSupportTicket);
}
