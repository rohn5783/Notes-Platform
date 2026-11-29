import { getHeader, type ApiRequest, type ApiReply } from "../../types/api.js";
import mongoose from "mongoose";
import Note from "../notes/note.model.js";
import {
  applyBuyerWatermark,
  createWatermarkCacheKey,
  getOrCreateCachedWatermark,
} from "./services/watermark.service.js";
import { fetchDemoPdfBuffer } from "./services/pdf-storage.service.js";

export async function getFreeDemoPreview(req: ApiRequest, res: ApiReply) {
  const { noteId } = req.params;
  if (!mongoose.isValidObjectId(noteId)) {
    return res.code(404).send({ success: false, message: "Demo not found." });
  }

  try {
    const note = await Note.findOne({ _id: noteId, status: "published" })
      .select("title subject demoPageCount updatedAt +demoCloudinaryPublicId")
      .lean();
    const pageCount = note?.demoPageCount ?? 0;
    if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > 5) {
      return res.code(404).send({ success: false, message: "A free demo is not available for this note." });
    }

    const buyerEmail = req.user?.email || "buyer@notesplatform.com";
    const buyerId = req.userId || req.user?.id || buyerEmail;
    const fileVersion = note.demoCloudinaryPublicId || note.updatedAt?.toISOString() || noteId;
    const cacheKey = createWatermarkCacheKey(noteId, fileVersion, buyerId, buyerEmail);
    const etag = `"demo-${cacheKey}"`;

    if (getHeader(req, "if-none-match") === etag) {
      res.headers({
        ETag: etag,
        "Cache-Control": "private, no-cache",
        Vary: "Cookie, Authorization",
      });
      return res.code(304).send();
    }

    const watermarkedBuffer = await getOrCreateCachedWatermark(cacheKey, async () => {
      const demoBuffer = await fetchDemoPdfBuffer(note);
      return applyBuyerWatermark(demoBuffer, buyerEmail);
    });

    res.headers({
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="note-${noteId}-free-demo.pdf"`,
      "Content-Length": watermarkedBuffer.length,
      ETag: etag,
      "Cache-Control": "private, no-cache",
      Vary: "Cookie, Authorization",
      "X-Content-Type-Options": "nosniff",
    });
    return res.send(watermarkedBuffer);
  } catch (error) {
    console.error("Free demo preview failed:", error.message);
    if (error.code === "PDF_STORAGE_TIMEOUT") {
      return res.code(504).send({
        success: false,
        message: "The demo PDF storage took too long to respond. Please retry.",
      });
    }
    return res.code(502).send({ success: false, message: "Unable to load this free demo right now." });
  }
}
