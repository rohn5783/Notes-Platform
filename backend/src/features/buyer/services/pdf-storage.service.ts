import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import cloudinary from "../../../config/cloudinary.js";
import {
  deleteCachePrefix,
  getCachedBuffer,
  setCachedBuffer,
} from "../../../config/valkey.js";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";

const remotePdfTimeoutMs = 25_000;
const rawPdfL1TtlMs = 15 * 60 * 1000;
const rawPdfL1MaxBytes = 48 * 1024 * 1024;
const rawPdfMaxEntryBytes = 10 * 1024 * 1024;
const rawPdfValkeyTtlSeconds = 30 * 60;

const rawPdfL1Cache = new Map<string, { buffer: Buffer; expiresAt: number }>();
const pendingRawPdfFetches = new Map<string, Promise<Buffer>>();
let rawPdfL1Bytes = 0;

function createRawPdfCacheKey(kind: "note" | "demo", noteId: string, version: string) {
  const hash = crypto
    .createHash("sha256")
    .update(`${kind}\0${noteId}\0${version}`)
    .digest("hex");
  return `${kind}:${noteId}:${hash}`;
}

function getRawPdfFromL1(key: string): Buffer | undefined {
  const entry = rawPdfL1Cache.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    rawPdfL1Cache.delete(key);
    rawPdfL1Bytes -= entry.buffer.length;
    return undefined;
  }
  // Refresh LRU order.
  rawPdfL1Cache.delete(key);
  rawPdfL1Cache.set(key, entry);
  return entry.buffer;
}

function setRawPdfInL1(key: string, buffer: Buffer): void {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0 || buffer.length > rawPdfMaxEntryBytes) {
    return;
  }

  const previous = rawPdfL1Cache.get(key);
  if (previous) {
    rawPdfL1Cache.delete(key);
    rawPdfL1Bytes -= previous.buffer.length;
  }

  while (rawPdfL1Bytes + buffer.length > rawPdfL1MaxBytes) {
    const oldestKey = rawPdfL1Cache.keys().next().value;
    if (!oldestKey) break;
    const oldest = rawPdfL1Cache.get(oldestKey);
    rawPdfL1Cache.delete(oldestKey);
    if (oldest) rawPdfL1Bytes -= oldest.buffer.length;
  }

  rawPdfL1Cache.set(key, { buffer, expiresAt: Date.now() + rawPdfL1TtlMs });
  rawPdfL1Bytes += buffer.length;
}

export async function warmRawPdfCache(
  kind: "note" | "demo",
  noteId: string,
  version: string,
  buffer: Buffer,
): Promise<void> {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0 || buffer.length > rawPdfMaxEntryBytes) {
    return;
  }
  const cacheKey = createRawPdfCacheKey(kind, noteId, version);
  setRawPdfInL1(cacheKey, buffer);
  await setCachedBuffer(`pdf:raw:${cacheKey}`, buffer, rawPdfValkeyTtlSeconds);
}

export async function invalidateNoteRawPdfCache(noteId: string): Promise<void> {
  const notePrefix = `note:${noteId}:`;
  const demoPrefix = `demo:${noteId}:`;
  for (const [key, entry] of rawPdfL1Cache) {
    if (key.startsWith(notePrefix) || key.startsWith(demoPrefix)) {
      rawPdfL1Cache.delete(key);
      rawPdfL1Bytes -= entry.buffer.length;
    }
  }
  await Promise.all([
    deleteCachePrefix(`pdf:raw:${notePrefix}`),
    deleteCachePrefix(`pdf:raw:${demoPrefix}`),
  ]);
}

async function getOrFetchCachedRawPdf(
  kind: "note" | "demo",
  noteId: string,
  version: string,
  fetcher: () => Promise<Buffer>,
): Promise<Buffer> {
  const cacheKey = createRawPdfCacheKey(kind, noteId, version);
  const l1Hit = getRawPdfFromL1(cacheKey);
  if (l1Hit) return l1Hit;

  const pending = pendingRawPdfFetches.get(cacheKey);
  if (pending) return pending;

  const task = (async () => {
    const redisKey = `pdf:raw:${cacheKey}`;
    const l2Hit = await getCachedBuffer(redisKey);
    if (l2Hit && l2Hit.length > 0) {
      setRawPdfInL1(cacheKey, l2Hit);
      return l2Hit;
    }

    const fetched = await fetcher();
    if (Buffer.isBuffer(fetched) && fetched.length > 0 && fetched.length <= rawPdfMaxEntryBytes) {
      setRawPdfInL1(cacheKey, fetched);
      void setCachedBuffer(redisKey, fetched, rawPdfValkeyTtlSeconds);
    }
    return fetched;
  })().finally(() => {
    pendingRawPdfFetches.delete(cacheKey);
  });

  pendingRawPdfFetches.set(cacheKey, task);
  return task;
}

async function tryReadLocalPdf(sanitizedPath: string): Promise<Buffer | null> {
  try {
    return await fs.readFile(sanitizedPath);
  } catch {
    return null;
  }
}

async function fetchRemotePdfBuffer(url, storageName) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), remotePdfTimeoutMs);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`${storageName} PDF fetch failed with status ${response.status}.`);
    }
    const contentLength = Number(response.headers.get("content-length"));
    if (Number.isFinite(contentLength) && contentLength > 25 * 1024 * 1024) {
      throw new Error(`${storageName} PDF exceeds maximum allowed size.`);
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.subarray(0, 1024).toString("latin1").indexOf("%PDF-") === -1) {
      throw new Error(`${storageName} did not return a valid PDF file.`);
    }
    return buffer;
  } catch (error) {
    if (error.name === "AbortError") {
      const timeoutError = new Error(`${storageName} PDF fetch timed out.`) as Error & { code?: string };
      timeoutError.code = "PDF_STORAGE_TIMEOUT";
      throw timeoutError;
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Fetches the original raw PDF bytes for a given note.
 * Supports:
 *  1. Local file system storage (with path traversal security checks)
 *  2. Cloudinary raw authenticated resource (configured in project)
 *  3. AWS S3 or remote HTTP stream
 *  4. Fallback developer sample PDF generator if running locally without external assets
 *
 * @param {Object} note - MongoDB Note document
 * @returns {Promise<Buffer>} - Buffer of the raw PDF
 */
export async function fetchCloudinaryPdfBuffer(publicId) {
  if (!publicId) throw new Error("PDF storage ID is missing.");
  const downloadUrl = cloudinary.utils.private_download_url(
    publicId,
    "pdf",
    {
      resource_type: "raw",
      type: "authenticated",
      expires_at: Math.floor(Date.now() / 1000) + 10 * 60,
    },
  );
  return fetchRemotePdfBuffer(downloadUrl, "Cloudinary");
}

export async function fetchDemoPdfBuffer(note) {
  const noteId = note._id.toString();
  const version = note.demoCloudinaryPublicId
    || note.updatedAt?.toISOString?.()
    || `${note.title || ""}:${note.subject || ""}:${note.demoPageCount || 0}`;

  return getOrFetchCachedRawPdf("demo", noteId, version, async () => {
    const localDir = process.env.LOCAL_DEMO_DIR || path.join(process.cwd(), "uploads", "demos");
    const sanitizedPath = path.resolve(localDir, path.basename(`${noteId}.pdf`));
    const localPdf = await tryReadLocalPdf(sanitizedPath);
    if (localPdf) return localPdf;

    if (note.demoCloudinaryPublicId) {
      return await fetchCloudinaryPdfBuffer(note.demoCloudinaryPublicId);
    }

    return await createSamplePdf(note);
  });
}

export async function fetchOriginalPdfBuffer(note) {
  const noteId = note._id.toString();
  const version = note.cloudinaryPublicId
    || note.s3Key
    || note.updatedAt?.toISOString?.()
    || `${note.title || ""}:${note.subject || ""}:${note.description || ""}`;

  return getOrFetchCachedRawPdf("note", noteId, version, async () => {
    // Option 1: Local File System storage (e.g., uploads/notes/<noteId>.pdf)
    const localDir = process.env.LOCAL_PDF_DIR || path.join(process.cwd(), "uploads", "notes");
    const sanitizedPath = path.resolve(localDir, path.basename(`${noteId}.pdf`));
    const localPdf = await tryReadLocalPdf(sanitizedPath);
    if (localPdf) return localPdf;

    // Option 2: Cloudinary Raw Authenticated Storage (used in this repository)
    if (note.cloudinaryPublicId) {
      return await fetchCloudinaryPdfBuffer(note.cloudinaryPublicId);
    }

    // Option 3: AWS S3 Storage (if s3Key or S3 bucket is configured)
    if (note.s3Key && process.env.AWS_S3_BUCKET && note.s3Url) {
      return fetchRemotePdfBuffer(note.s3Url, "S3");
    }

    // Fallback for Development & Testing:
    // If the note has no uploaded asset yet, generate a valid multi-page PDF on-the-fly
    // so testing and offline verification work immediately without external dependencies.
    return await createSamplePdf(note);
  });
}

/**
 * Creates an in-memory test PDF when no external storage asset is linked.
 */
async function createSamplePdf(note) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const boldFont = await doc.embedFont(StandardFonts.HelveticaBold);

  // Page 1: Title and Overview
  const page1 = doc.addPage([595.28, 841.89]); // A4
  page1.drawText(note.title || "Study Notes", {
    x: 50,
    y: 780,
    size: 24,
    font: boldFont,
    color: rgb(0.1, 0.1, 0.2),
  });
  page1.drawText(`Subject: ${note.subject || "General"}`, {
    x: 50,
    y: 745,
    size: 14,
    font,
    color: rgb(0.3, 0.3, 0.4),
  });
  page1.drawText(
    note.description || "Comprehensive lecture notes and study material for exam preparation.",
    {
      x: 50,
      y: 710,
      size: 11,
      font,
      color: rgb(0.2, 0.2, 0.2),
    },
  );

  // Add dummy study notes content
  for (let i = 1; i <= 15; i++) {
    page1.drawText(
      `Chapter ${i}. Key Concepts, Formulations, and Problem Sets for Academic Success`,
      {
        x: 50,
        y: 680 - i * 35,
        size: 10,
        font,
        color: rgb(0.2, 0.2, 0.2),
      },
    );
  }

  // Page 2: Detailed Syllabus
  const page2 = doc.addPage([595.28, 841.89]);
  page2.drawText("Detailed Formula Reference & Summary", {
    x: 50,
    y: 780,
    size: 20,
    font: boldFont,
    color: rgb(0.1, 0.1, 0.2),
  });
  for (let i = 1; i <= 18; i++) {
    page2.drawText(`Theorem ${i}: Standard equations, proofs, and verified sample solutions.`, {
      x: 50,
      y: 740 - i * 35,
      size: 10,
      font,
      color: rgb(0.25, 0.25, 0.25),
    });
  }

  const bytes = await doc.save();
  return Buffer.from(bytes);
}
