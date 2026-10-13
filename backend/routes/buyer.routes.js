import { Router } from "express";
import { createApiRateLimit } from "../middleware/redis-rate-limit.js";
import { authUser, requireRole, requireVerifiedEmail } from "../middleware/auth.middleware.js";
import {
  createBuyerSupportTicket,
  createNoteCheckout,
  downloadPurchasedNote,
  getBuyerOrders,
  getCatalog,
  verifyNoteCheckout,
  updateBuyerProfile,
} from "../controllers/buyer.controller.js";
import { getOfflineWatermarkedPdf } from "../controllers/notes-download.controller.js";
import { getFreeDemoPreview } from "../controllers/demo.controller.js";

const buyerRouter = Router();
const supportLimiter = createApiRateLimit("buyer-support", {
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (_req, res) =>
    res.status(429).json({ success: false, message: "Too many support requests. Try again later." }),
});
const checkoutLimiter = createApiRateLimit("buyer-checkout", {
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (_req, res) =>
    res.status(429).json({ success: false, message: "Too many checkout attempts. Try again later." }),
});
const verifyPaymentLimiter = createApiRateLimit("buyer-payment-verify", {
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (_req, res) =>
    res.status(429).json({ success: false, message: "Too many payment checks. Try again later." }),
});

buyerRouter.use(authUser, requireRole("buyer"), requireVerifiedEmail);
buyerRouter.get("/notes", getCatalog);
buyerRouter.get("/notes/:noteId/demo-preview", getFreeDemoPreview);
buyerRouter.get("/orders", getBuyerOrders);
buyerRouter.post("/notes/:noteId/checkout", checkoutLimiter, createNoteCheckout);
buyerRouter.post("/checkout/verify", verifyPaymentLimiter, verifyNoteCheckout);
buyerRouter.get("/notes/:noteId/file", downloadPurchasedNote);
buyerRouter.get("/notes/:noteId/offline-download", getOfflineWatermarkedPdf);
buyerRouter.patch("/profile", updateBuyerProfile);
buyerRouter.post("/support", supportLimiter, createBuyerSupportTicket);

export default buyerRouter;
