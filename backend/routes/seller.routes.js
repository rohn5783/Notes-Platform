import { Router } from "express";
import express from "express";
import { createApiRateLimit } from "../middleware/redis-rate-limit.js";
import { authUser, requireRole, requireVerifiedEmail } from "../middleware/auth.middleware.js";
import {
  createNote,
  createSupportTicket,
  deleteNoteCover,
  deleteNote,
  downloadNoteFile,
  getOrders,
  getPayments,
  getSellerDashboard,
  listNotes,
  updateProfile,
  uploadNoteDemoFile,
  uploadNoteCover,
  uploadNoteFile,
  updateNote,
} from "../controllers/seller.controller.js";

const sellerRouter = Router();
const uploadLimiter = createApiRateLimit("seller-upload", {
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (_req, res) =>
    res.status(429).json({ success: false, message: "Too many uploads. Try again later." }),
});
const coverUploadLimiter = createApiRateLimit("seller-cover-upload", {
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (_req, res) =>
    res.status(429).json({ success: false, message: "Too many cover uploads. Try again later." }),
});
const supportLimiter = createApiRateLimit("seller-support", {
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (_req, res) =>
    res.status(429).json({ success: false, message: "Too many support requests. Try again later." }),
});

sellerRouter.use(authUser, requireRole("seller"), requireVerifiedEmail);
sellerRouter.get("/dashboard", getSellerDashboard);
sellerRouter.get("/notes", listNotes);
sellerRouter.post("/notes", createNote);
sellerRouter.patch("/notes/:noteId", updateNote);
sellerRouter.put(
  "/notes/:noteId/cover",
  coverUploadLimiter,
  express.raw({ type: "*/*", limit: "5mb" }),
  uploadNoteCover,
);
sellerRouter.delete("/notes/:noteId/cover", deleteNoteCover);
sellerRouter.put(
  "/notes/:noteId/file",
  uploadLimiter,
  express.raw({ type: "application/pdf", limit: "10mb" }),
  uploadNoteFile,
);
sellerRouter.put(
  "/notes/:noteId/demo-file",
  uploadLimiter,
  express.raw({ type: "application/pdf", limit: "10mb" }),
  uploadNoteDemoFile,
);
sellerRouter.get("/notes/:noteId/file", downloadNoteFile);
sellerRouter.delete("/notes/:noteId", deleteNote);
sellerRouter.get("/orders", getOrders);
sellerRouter.get("/payments", getPayments);
sellerRouter.patch("/profile", updateProfile);
sellerRouter.post("/support", supportLimiter, createSupportTicket);

export default sellerRouter;
