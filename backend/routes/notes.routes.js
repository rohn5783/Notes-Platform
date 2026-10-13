import { Router } from "express";
import { authUser } from "../middleware/auth.middleware.js";
import { getOfflineWatermarkedPdf } from "../controllers/notes-download.controller.js";

const notesRouter = Router();

/**
 * Secured GET route: /api/notes/offline-download/:noteId
 * Accessible only by authenticated buyers who have paid for the note.
 */
notesRouter.get("/offline-download/:noteId", authUser, getOfflineWatermarkedPdf);

export default notesRouter;
