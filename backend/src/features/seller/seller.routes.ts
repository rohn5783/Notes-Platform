import type { FastifyInstance } from "fastify";
import { authUser, requireRole, requireVerifiedEmail } from "../../middleware/auth.middleware.js";
import { createApiRateLimit } from "../../middleware/valkey-rate-limit.js";
import {
  createNote, createSupportTicket, deleteNoteCover, deleteNote,
  downloadNoteFile, getOrders, getPayments, getSellerDashboard,
  listNotes, updateProfile, uploadNoteDemoFile, uploadNoteCover,
  uploadNoteFile, updateNote,
} from "./seller.controller.js";

const limit = (name: string, message: string) =>
  createApiRateLimit(name, { windowMs: 15 * 60_000, limit: 5, message });

export default async function sellerRoutes(app: FastifyInstance) {
  app.addHook("preHandler", authUser);
  app.addHook("preHandler", requireRole("seller"));
  app.addHook("preHandler", requireVerifiedEmail);

  app.get("/dashboard", getSellerDashboard);
  app.get("/notes", listNotes);
  app.post("/notes", createNote);
  app.patch("/notes/:noteId", updateNote);
  app.put("/notes/:noteId/cover", {
    bodyLimit: 5 * 1024 * 1024,
    config: limit("seller-cover-upload", "Too many cover uploads. Try again later."),
  }, uploadNoteCover);
  app.delete("/notes/:noteId/cover", deleteNoteCover);
  app.put("/notes/:noteId/file", {
    bodyLimit: 10 * 1024 * 1024,
    config: limit("seller-upload", "Too many uploads. Try again later."),
  }, uploadNoteFile);
  app.put("/notes/:noteId/demo-file", {
    bodyLimit: 10 * 1024 * 1024,
    config: limit("seller-upload", "Too many uploads. Try again later."),
  }, uploadNoteDemoFile);
  app.get("/notes/:noteId/file", downloadNoteFile);
  app.delete("/notes/:noteId", deleteNote);
  app.get("/orders", getOrders);
  app.get("/payments", getPayments);
  app.patch("/profile", updateProfile);
  app.post("/support", { config: createApiRateLimit("seller-support", {
    windowMs: 60 * 60_000, limit: 5, message: "Too many support requests. Try again later.",
  }) }, createSupportTicket);
}
