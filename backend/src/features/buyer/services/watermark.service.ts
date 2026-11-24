import { PDFDocument, rgb, degrees, StandardFonts } from "pdf-lib";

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
    updateMetadata: true,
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

  // 4. Iterate over EVERY page and stamp the diagonal watermark
  for (const page of pages) {
    const { width, height } = page.getSize();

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

    // Anchor position for page centroid alignment
    const x = width / 2 - dx;
    const y = height / 2 - dy;

    // Draw primary diagonal watermark across page center
    page.drawText(watermarkText, {
      x,
      y,
      size: fontSize,
      font,
      color: watermarkColor,
      opacity: watermarkOpacity,
      rotate: degrees(angleDeg),
    });
  }

  // 5. Flatten / serialize modified PDF in memory (RAM)
  const modifiedBytes = await pdfDoc.save({ useObjectStreams: true });
  return Buffer.from(modifiedBytes);
}
