import { PDFDocument, rgb, degrees, StandardFonts } from "pdf-lib";
import crypto from "node:crypto";
import {
  deleteCachePrefix,
  getCachedBuffer,
  setCachedBuffer,
} from "../../../config/valkey.js";

const watermarkCacheTtlMs = 10 * 60 * 1000;
const watermarkValkeyTtlSeconds = 10 * 60;
const maxCachedPdfBytes = 48 * 1024 * 1024;
const maxCachedPdfEntryBytes = 12 * 1024 * 1024;
const maxValkeyPdfEntryBytes = 10 * 1024 * 1024;
const watermarkCache = new Map<string, { buffer: Buffer; expiresAt: number }>();
const pendingWatermarks = new Map<string, Promise<Buffer>>();
let watermarkCacheBytes = 0;

export function createWatermarkCacheKey(
  noteId: string,
  fileVersion: string,
  buyerId: string,
  buyerEmail: string,
) {
  const hash = crypto
    .createHash("sha256")
    .update(`${noteId}\0${fileVersion}\0${buyerId}\0${buyerEmail}`)
    .digest("hex");
  return `${noteId}:${hash}`;
}

export async function invalidateNoteWatermarkCache(noteId: string): Promise<void> {
  const prefix = `${noteId}:`;
  for (const [key, entry] of watermarkCache) {
    if (key.startsWith(prefix)) {
      watermarkCache.delete(key);
      watermarkCacheBytes -= entry.buffer.length;
    }
  }
  await deleteCachePrefix(`pdf:wm:${prefix}`);
}

function getCachedWatermark(key: string) {
  const entry = watermarkCache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    watermarkCache.delete(key);
    watermarkCacheBytes -= entry.buffer.length;
    return undefined;
  }
  watermarkCache.delete(key);
  watermarkCache.set(key, entry);
  return entry.buffer;
}

function cacheWatermark(key: string, buffer: Buffer) {
  if (buffer.length > maxCachedPdfEntryBytes) return;

  const previous = watermarkCache.get(key);
  if (previous) {
    watermarkCache.delete(key);
    watermarkCacheBytes -= previous.buffer.length;
  }

  while (watermarkCacheBytes + buffer.length > maxCachedPdfBytes) {
    const oldestKey = watermarkCache.keys().next().value;
    if (!oldestKey) break;
    const oldest = watermarkCache.get(oldestKey);
    watermarkCache.delete(oldestKey);
    if (oldest) watermarkCacheBytes -= oldest.buffer.length;
  }

  watermarkCache.set(key, { buffer, expiresAt: Date.now() + watermarkCacheTtlMs });
  watermarkCacheBytes += buffer.length;
}

export async function getOrCreateCachedWatermark(
  key: string,
  create: () => Promise<Buffer>,
) {
  const cached = getCachedWatermark(key);
  if (cached) return cached;

  const pending = pendingWatermarks.get(key);
  if (pending) return pending;

  const generation = (async () => {
    const redisKey = `pdf:wm:${key}`;
    const l2Hit = await getCachedBuffer(redisKey);
    if (l2Hit && l2Hit.length > 0) {
      cacheWatermark(key, l2Hit);
      return l2Hit;
    }

    const buffer = await create();
    cacheWatermark(key, buffer);
    if (buffer.length <= maxValkeyPdfEntryBytes) {
      void setCachedBuffer(redisKey, buffer, watermarkValkeyTtlSeconds);
    }
    return buffer;
  })().finally(() => pendingWatermarks.delete(key));

  pendingWatermarks.set(key, generation);
  return generation;
}

/**
 * Dynamically applies a secure diagonal watermark to every page of a PDF in memory.
 * 
 * Mathematical Formulation for Exact Diagonal Page Centering:
 * -------------------------------------------------------------
 * In pdf-lib, `page.drawText(text, { x, y, rotate: degrees(angle) })` rotates text
 * around its anchor point (x, y) - which represents the bottom-left baseline of the string.
 * 
 * If (x, y) were placed naively at (width / 2, height / 2), the text would originate
 * at the center and extend outward toward the upper-right quadrant, leaving the center unaligned.
 * 
 * To ensure the rotated text's bounding center matches the exact page center:
 * 1. Measure unrotated text dimensions using the loaded font:
 *      W = font.widthOfTextAtSize(watermarkText, fontSize)
 *      H = font.heightAtSize(fontSize)
 * 2. Unrotated text center relative to anchor (x, y):
 *      (W / 2, H / 2)
 * 3. Rotational transformation matrix for angle θ:
 *      [ dx ]   [ cos(θ)  -sin(θ) ] [ W / 2 ]
 *      [ dy ] = [ sin(θ)   cos(θ) ] [ H / 2 ]
 *      dx = (W / 2) * cos(θ) - (H / 2) * sin(θ)
 *      dy = (W / 2) * sin(θ) + (H / 2) * cos(θ)
 * 4. To place the center at the page centroid (pageWidth / 2, pageHeight / 2):
 *      x = (pageWidth / 2) - dx
 *      y = (pageHeight / 2) - dy
 * 
 * Diagonal Angle:
 *      θ = Math.atan2(pageHeight, pageWidth)
 * This aligns the text slope with the natural diagonal of any aspect ratio (Portrait/Landscape/A4/Letter).
 *
 * @param {Buffer|Uint8Array|ArrayBuffer} originalPdfBuffer - Raw PDF bytes in RAM
 * @param {string} buyerEmail - Email address of the purchasing buyer
 * @returns {Promise<Buffer>} - Flattened watermarked PDF buffer in RAM
 */
export async function applyBuyerWatermark(originalPdfBuffer, buyerEmail) {
  if (!originalPdfBuffer || originalPdfBuffer.length === 0) {
    throw new Error("Invalid PDF buffer provided for watermarking.");
  }

  // 1. Load the PDF document in memory
  const pdfDoc = await PDFDocument.load(originalPdfBuffer, {
    ignoreEncryption: false,
    updateMetadata: false,
  });

  // 2. Embed standard Helvetica Bold font
  const font = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const watermarkText = `Purchased by: ${buyerEmail || "buyer@notesplatform.com"}`;

  // 3. Watermark style parameters as specified
  // Style: Light gray (rgb: 0.6, 0.6, 0.6), 30% opacity (0.3)
  const watermarkColor = rgb(0.6, 0.6, 0.6);
  const watermarkOpacity = 0.3;

  const pages = pdfDoc.getPages();
  if (pages.length === 0) {
    throw new Error("PDF document contains no pages.");
  }

  // Reuse computed font measurements and trigonometry for pages with identical dimensions.
  const geometryByPageSize = new Map<
    string,
    { fontSize: number; x: number; y: number; angleDeg: number }
  >();

  // 4. Iterate over EVERY page and stamp the diagonal watermark
  for (const page of pages) {
    const { width, height } = page.getSize();
    const sizeKey = `${width.toFixed(2)}x${height.toFixed(2)}`;
    let geometry = geometryByPageSize.get(sizeKey);

    if (!geometry) {
      // Dynamically scale font size proportionally to page diagonal (bound between 18 and 32pt)
      const pageDiagonal = Math.sqrt(width * width + height * height);
      const fontSize = Math.min(32, Math.max(18, Math.round(pageDiagonal / 36)));

      // Measure text dimensions
      const textWidth = font.widthOfTextAtSize(watermarkText, fontSize);
      const textHeight = font.heightAtSize(fontSize);

      // Calculate natural page diagonal angle
      const angleRad = Math.atan2(height, width);
      const angleDeg = (angleRad * 180) / Math.PI;

      // Center offset displacement trigonometry
      const halfWidth = textWidth / 2;
      const halfHeight = textHeight / 2;
      const cosAngle = Math.cos(angleRad);
      const sinAngle = Math.sin(angleRad);

      const dx = halfWidth * cosAngle - halfHeight * sinAngle;
      const dy = halfWidth * sinAngle + halfHeight * cosAngle;

      geometry = {
        fontSize,
        x: width / 2 - dx,
        y: height / 2 - dy,
        angleDeg,
      };
      geometryByPageSize.set(sizeKey, geometry);
    }

    // Draw primary diagonal watermark across page center
    page.drawText(watermarkText, {
      x: geometry.x,
      y: geometry.y,
      size: geometry.fontSize,
      font,
      color: watermarkColor,
      opacity: watermarkOpacity,
      rotate: degrees(geometry.angleDeg),
    });
  }

  // 5. Flatten / serialize modified PDF in memory (RAM)
  const modifiedBytes = await pdfDoc.save({ useObjectStreams: true });
  return Buffer.from(modifiedBytes.buffer, modifiedBytes.byteOffset, modifiedBytes.byteLength);
}
