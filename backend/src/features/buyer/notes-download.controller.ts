import { getHeader, type ApiRequest, type ApiReply } from "../../types/api.js";
import mongoose from "mongoose";
import Note from "../notes/note.model.js";
import Order from "../orders/order.model.js";
import { deleteCacheKey, getCachedString, setCachedString } from "../../config/valkey.js";
import { fetchOriginalPdfBuffer } from "./services/pdf-storage.service.js";
import {
  applyBuyerWatermark,
  createWatermarkCacheKey,
  getOrCreateCachedWatermark,
} from "./services/watermark.service.js";

const ENTITLEMENT_CACHE_TTL_SECONDS = 300;

export function entitlementCacheKey(buyerId: string, noteId: string) {
  return `entitlement:${buyerId}:${noteId}`;
}

export async function cacheBuyerNoteEntitlement(buyerId: string, noteId: string): Promise<void> {
  await setCachedString(entitlementCacheKey(buyerId, noteId), "1", ENTITLEMENT_CACHE_TTL_SECONDS);
}

export async function invalidateBuyerNoteEntitlement(buyerId: string, noteId: string): Promise<void> {
  await deleteCacheKey(entitlementCacheKey(buyerId, noteId));
}

/**
 * Controller: Handles secure delivery of watermarked PDFs for paid buyers.
 * Endpoint: GET /api/notes/offline-download/:noteId
 *
 * Requirements:
 * - Checks user authentication and extracts `req.user.email`.
 * - Verifies that the buyer has completed a purchase for this note.
 * - Retrieves original PDF from local file system or remote storage.
 * - Dynamically draws a diagonal watermark on every page in RAM using pdf-lib.
 * - Flattens the PDF in memory without writing temp files to disk.
 * - Streams/sends the raw binary back to the client with inline headers.
 */
export async function getOfflineWatermarkedPdf(req: ApiRequest, res: ApiReply) {
  const { noteId } = req.params;

  // 1. Validate Note ID format
  if (!mongoose.isValidObjectId(noteId)) {
    return res.code(400).send({
      success: false,
      message: "Invalid Note ID provided.",
    });
  }

  // 2. Validate user identity and email from auth middleware
  const buyerEmail = req.user?.email;
  const buyerId = req.userId || req.user?.id;

  if (!buyerEmail || !buyerId) {
    return res.code(401).send({
      success: false,
      message: "Authentication is required. User email was not resolved.",
    });
  }

  try {
    // 3. Verify Note existence & cached entitlement concurrently
    const [note, cachedEntitlement] = await Promise.all([
      Note.findOne({ _id: noteId, status: { $in: ["published", "archived"] } })
        .select("_id sellerId title subject description updatedAt +cloudinaryPublicId +cloudinaryAssetId")
        .lean(),
      getCachedString(entitlementCacheKey(buyerId, noteId)),
    ]);

    if (!note) {
      return res.code(404).send({
        success: false,
        message: "Note not found or is no longer published.",
      });
    }

    // 4. Verify Purchase Status
    // A buyer can download if they completed an order or if they are the seller/owner
    const isOwner = note.sellerId?.toString() === buyerId;
    let authorized = isOwner || cachedEntitlement === "1";

    if (!authorized) {
      const completedOrder = await Order.exists({ buyerId, noteId, status: "completed" });
      authorized = Boolean(completedOrder);
      if (authorized) {
        void cacheBuyerNoteEntitlement(buyerId, noteId);
      }
    }

    if (!authorized) {
      return res.code(403).send({
        success: false,
        message: "Access forbidden. A completed purchase is required to download this note for offline reading.",
      });
    }

    // 5. Reuse the generated buyer-specific PDF for repeat requests. Concurrent
    // requests for the same buyer and file share one fetch/watermark operation.
    const fileVersion = note.cloudinaryPublicId || note.updatedAt?.toISOString() || noteId;
    const cacheKey = createWatermarkCacheKey(noteId, fileVersion, buyerId, buyerEmail);
    const etag = `"${cacheKey}"`;
    if (getHeader(req, "if-none-match") === etag) {
      res.header("ETag", etag);
      res.header("Cache-Control", "private, no-cache, no-store, must-revalidate");
      return res.code(304).send();
    }

    let watermarkedBuffer: Buffer;
    try {
      watermarkedBuffer = await getOrCreateCachedWatermark(cacheKey, async () => {
        let originalPdfBuffer: Buffer;
        try {
          originalPdfBuffer = await fetchOriginalPdfBuffer(note);
        } catch (fetchError) {
          console.error(`[OfflineDelivery] Failed to fetch PDF for note ${noteId}:`, fetchError.message);
          if (!fetchError.code) fetchError.code = "PDF_STORAGE_ERROR";
          throw fetchError;
        }
        if (!originalPdfBuffer || originalPdfBuffer.length === 0) {
          const missingPdfError = new Error("The requested PDF document file is empty or missing.") as Error & { code?: string };
          missingPdfError.code = "PDF_EMPTY";
          throw missingPdfError;
        }
        return applyBuyerWatermark(originalPdfBuffer, buyerEmail);
      });
    } catch (generationError) {
      if (generationError.code === "PDF_EMPTY") {
        return res.code(404).send({ success: false, message: generationError.message });
      }
      if (generationError.code === "PDF_STORAGE_ERROR" || generationError.code === "PDF_STORAGE_TIMEOUT") {
        return res.code(generationError.code === "PDF_STORAGE_TIMEOUT" ? 504 : 502).send({
          success: false,
          message: generationError.code === "PDF_STORAGE_TIMEOUT"
            ? "The PDF storage took too long to respond. Please retry."
            : "Unable to retrieve the original PDF document from storage.",
        });
      }
      throw generationError;
    }

    // 7. Configure strict security & delivery headers
    // - Content-Type: application/pdf (Raw PDF binary)
    // - Content-Disposition: inline (instructs browser not to trigger "Save As" file download)
    // - Cache-Control: private, no-store (prevents browser/proxies from caching raw PDF to disk)
    // - X-Content-Type-Options: nosniff
    res.header("Content-Type", "application/pdf");
    res.header("Content-Disposition", `inline; filename="note-${noteId}-preview.pdf"`);
    res.header("Content-Length", watermarkedBuffer.length);
    res.header("ETag", etag);
    res.header("Cache-Control", "private, no-cache, no-store, must-revalidate");
    res.header("Pragma", "no-cache");
    res.header("Expires", "0");
    res.header("X-Content-Type-Options", "nosniff");

    // 8. Send the in-memory watermarked PDF buffer directly to the client
    return res.send(watermarkedBuffer);
  } catch (error) {
    console.error(`[OfflineDelivery] Error generating watermarked PDF for note ${noteId}:`, error);
    return res.code(500).send({
      success: false,
      message: "An internal error occurred while watermarking and preparing your document.",
    });
  }
}
