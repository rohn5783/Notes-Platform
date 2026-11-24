import type { FastifyInstance } from "fastify";
import { authUser } from "../../middleware/auth.middleware.js";
import { getOfflineWatermarkedPdf } from "../buyer/notes-download.controller.js";

export default async function notesRoutes(app: FastifyInstance) {
  app.get("/offline-download/:noteId", { preHandler: authUser }, getOfflineWatermarkedPdf);
}
