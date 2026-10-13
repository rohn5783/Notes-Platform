import mongoose from "mongoose";
import Note from "../model/note.model.js";
import { applyBuyerWatermark } from "../services/watermark.service.js";
import { fetchCloudinaryPdfBuffer } from "../services/pdf-storage.service.js";

export async function getFreeDemoPreview(req, res) {
  const { noteId } = req.params;
  if (!mongoose.isValidObjectId(noteId)) {
    return res.status(404).json({ success: false, message: "Demo not found." });
  }

  try {
    const note = await Note.findOne({ _id: noteId, status: "published" })
      .select("title demoPageCount +demoCloudinaryPublicId")
      .lean();
    const pageCount = note?.demoPageCount ?? 0;
    if (!note?.demoCloudinaryPublicId || !Number.isInteger(pageCount) || pageCount < 1 || pageCount > 5) {
      return res.status(404).json({ success: false, message: "A free demo is not available for this note." });
    }

    const demoBuffer = await fetchCloudinaryPdfBuffer(note.demoCloudinaryPublicId);
    const watermarkedBuffer = await applyBuyerWatermark(demoBuffer, req.user?.email);

    res.set({
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="note-${noteId}-free-demo.pdf"`,
      "Content-Length": watermarkedBuffer.length,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
    return res.end(watermarkedBuffer);
  } catch (error) {
    console.error("Free demo preview failed:", error.message);
    return res.status(502).json({ success: false, message: "Unable to load this free demo right now." });
  }
}
