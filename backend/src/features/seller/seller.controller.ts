import type { ApiRequest, ApiReply } from "../../types/api.js";
import { getHeader } from "../../types/api.js";
import crypto from "node:crypto";
import { Readable } from "node:stream";
import mongoose from "mongoose";
import cloudinary, { hasCloudinaryConfig } from "../../config/cloudinary.js";
import User from "../auth/user.model.js";
import Note from "../notes/note.model.js";
import Order from "../orders/order.model.js";
import Payment from "../orders/payment.model.js";
import SupportTicket from "../support/support-ticket.model.js";
import { sendSupportMail } from "../../config/mailer.js";
import { PDFDocument } from "pdf-lib";
import { invalidateUserAuthCache } from "../../middleware/auth.middleware.js";
import { invalidateCatalogCache } from "../buyer/buyer.controller.js";
import {
  invalidateNoteRawPdfCache,
  warmRawPdfCache,
} from "../buyer/services/pdf-storage.service.js";
import { invalidateNoteWatermarkCache } from "../buyer/services/watermark.service.js";

const maxNoteSize = 10 * 1024 * 1024;
const maxCoverImageSize = 5 * 1024 * 1024;

const fail = (res: ApiReply, status: number, message: string) =>
  res.code(status).send({ success: false, message });

function publicProfile(user) {
  return {
    id: user._id,
    username: user.username,
    displayName: user.displayName || user.username,
    email: user.email,
    role: user.role,
  };
}

function validateNoteFields(body: Record<string, any> = {}) {
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const description =
    typeof body.description === "string" ? body.description.trim() : "";
  const pricePaise = body.pricePaise;
  const promoCode = typeof body.promoCode === "string"
    ? body.promoCode.trim().toUpperCase()
    : "";
  const discountPercent = body.discountPercent === "" || body.discountPercent == null
    ? null
    : Number(body.discountPercent);

  if (!title || title.length > 120) return { error: "Enter a title up to 120 characters." };
  if (!subject || subject.length > 80) return { error: "Enter a subject up to 80 characters." };
  if (description.length > 1000) return { error: "Description must be 1000 characters or fewer." };
  if (!Number.isSafeInteger(pricePaise) || pricePaise < 0 || pricePaise > 100000000) {
    return { error: "Enter a valid price." };
  }
  if (promoCode && !/^[A-Z0-9_-]{3,32}$/.test(promoCode)) {
    return { error: "Promo code must be 3-32 letters, numbers, hyphens, or underscores." };
  }
  if (promoCode && (!Number.isInteger(discountPercent) || discountPercent < 1 || discountPercent > 100)) {
    return { error: "Enter a promo discount between 1% and 100%." };
  }
  if (!promoCode && discountPercent !== null) {
    return { error: "Add a promo code or clear its discount percentage." };
  }

  return {
    value: {
      title,
      subject,
      description,
      pricePaise,
      promoCode: promoCode || null,
      discountPercent,
    },
  };
}

export async function getSellerDashboard(req: ApiRequest, res: ApiReply) {
  try {
    const sellerId = req.userId;
    const sellerObjectId = new mongoose.Types.ObjectId(sellerId);
    const [notes, orderTotals, paymentTotals] = await Promise.all([
      Note.countDocuments({ sellerId, status: "published" }),
      Order.aggregate([
        { $match: { sellerId: sellerObjectId } },
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            pendingOrders: {
              $sum: { $cond: [{ $eq: ["$status", "pending"] }, 1, 0] },
            },
            completedOrders: {
              $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] },
            },
          },
        },
      ]),
      Payment.aggregate([
        { $match: { sellerId: sellerObjectId } },
        {
          $group: {
            _id: null,
            paidPaise: {
              $sum: { $cond: [{ $eq: ["$status", "completed"] }, "$amountPaise", 0] },
            },
            pendingPaise: {
              $sum: { $cond: [{ $eq: ["$status", "pending"] }, "$amountPaise", 0] },
            },
          },
        },
      ]),
    ]);

    return res.send({
      success: true,
      dashboard: {
        noteCount: notes,
        pendingOrders: orderTotals[0]?.pendingOrders ?? 0,
        completedOrders: orderTotals[0]?.completedOrders ?? 0,
        totalOrders: orderTotals[0]?.totalOrders ?? 0,
        paidPaise: paymentTotals[0]?.paidPaise ?? 0,
        pendingPaymentPaise: paymentTotals[0]?.pendingPaise ?? 0,
      },
    });
  } catch (error) {
    console.error("Seller dashboard request failed:", error.message);
    return fail(res, 500, "Unable to load the seller dashboard.");
  }
}

export async function listNotes(req: ApiRequest, res: ApiReply) {
  try {
    const notes = await Note.find({ sellerId: req.userId })
      .select("title subject description pricePaise promoCode discountPercent fileSize demoFileSize demoPageCount coverImageUrl status createdAt updatedAt")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    return res.send({ success: true, notes });
  } catch (error) {
    console.error("Seller notes request failed:", error.message);
    return fail(res, 500, "Unable to load notes.");
  }
}

export async function createNote(req: ApiRequest, res: ApiReply) {
  const validation = validateNoteFields(req.body);
  if (validation.error) return fail(res, 400, validation.error);

  try {
    const note = await Note.create({
      ...validation.value,
      sellerId: req.userId,
      status: "draft",
    });
    return res.code(201).send({ success: true, note });
  } catch (error) {
    console.error("Seller note creation failed:", error.message);
    return fail(res, 500, "Unable to create the note.");
  }
}

export async function updateNote(req: ApiRequest, res: ApiReply) {
  if (!mongoose.isValidObjectId(req.params.noteId)) {
    return fail(res, 404, "Note not found.");
  }
  const validation = validateNoteFields(req.body);
  if (validation.error) return fail(res, 400, validation.error);

  try {
    const note = await Note.findOne({
      _id: req.params.noteId,
      sellerId: req.userId,
      status: { $ne: "archived" },
    });
    if (!note) return fail(res, 404, "Note not found.");

    if (
      note.pricePaise !== validation.value.pricePaise &&
      await Order.exists({
        noteId: note._id,
        status: { $in: ["pending", "completed"] },
      })
    ) {
      return fail(res, 409, "The price cannot be changed while this note has active or completed orders.");
    }

    Object.assign(note, validation.value);
    await note.save();
    await invalidateCatalogCache();
    return res.send({ success: true, note });
  } catch (error) {
    console.error("Seller note update failed:", error.message);
    return fail(res, 500, "Unable to update the note.");
  }
}

function coverImageFormat(buffer) {
  if (
    buffer.length >= 8 &&
    buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) return "png";
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "jpg";
  }
  if (
    buffer.length >= 12 &&
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) return "webp";
  return null;
}

export async function uploadNoteCover(req: ApiRequest, res: ApiReply) {
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
    return fail(res, 400, "Choose a JPG, PNG, or WebP cover image.");
  }
  if (!mongoose.isValidObjectId(req.params.noteId)) {
    return fail(res, 404, "Note not found.");
  }
  if (req.body.length > maxCoverImageSize) {
    return fail(res, 413, "Cover images must be 5 MB or smaller.");
  }

  const formatsByMimeType = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
  };
  const mimeType = getHeader(req, "content-type")?.split(";")[0].trim().toLowerCase();
  const imageFormat = coverImageFormat(req.body);
  if (!imageFormat || formatsByMimeType[mimeType] !== imageFormat) {
    return fail(res, 415, "The cover must be a valid JPG, PNG, or WebP image.");
  }
  if (!hasCloudinaryConfig()) {
    return fail(res, 503, "Cloudinary storage is not configured on the server.");
  }

  try {
    const note = await Note.findOne({
      _id: req.params.noteId,
      sellerId: req.userId,
      status: { $ne: "archived" },
    }).select("+coverImagePublicId");
    if (!note) return fail(res, 404, "Note not found.");

    const publicId = `note-covers/${req.userId}/${crypto.randomUUID()}`;
    const uploadResult = await new Promise<any>((resolve, reject) => {
      const cloudinaryStream = cloudinary.uploader.upload_stream(
        {
          resource_type: "image",
          public_id: publicId,
          overwrite: false,
          unique_filename: false,
          use_filename: false,
          allowed_formats: ["jpg", "jpeg", "png", "webp"],
        },
        (error, result) => (error ? reject(error) : resolve(result)),
      );
      cloudinaryStream.on("error", reject);
      Readable.from([req.body]).on("error", reject).pipe(cloudinaryStream);
    });

    if (!uploadResult?.public_id) {
      throw new Error("Cloudinary did not return the uploaded cover image details.");
    }
    if (typeof uploadResult.secure_url !== "string" || !uploadResult.secure_url.startsWith("https://")) {
      await cloudinary.uploader.destroy(uploadResult.public_id, {
        resource_type: "image",
        invalidate: true,
      }).catch((cleanupError) => {
        console.error("Unable to remove cover image with an invalid URL:", cleanupError.message);
      });
      throw new Error("Cloudinary did not return a secure cover image URL.");
    }

    const oldPublicId = note.coverImagePublicId;
    note.coverImageUrl = uploadResult.secure_url;
    note.coverImagePublicId = uploadResult.public_id;
    try {
      await note.save();
    } catch (error) {
      await cloudinary.uploader.destroy(uploadResult.public_id, {
        resource_type: "image",
        invalidate: true,
      }).catch((cleanupError) => {
        console.error("Unable to remove unlinked cover image:", cleanupError.message);
      });
      throw error;
    }

    await invalidateCatalogCache();
    if (oldPublicId) {
      await cloudinary.uploader.destroy(oldPublicId, {
        resource_type: "image",
        invalidate: true,
      }).catch((error) => {
        console.error("Unable to remove replaced cover image:", error.message);
      });
    }
    return res.send({
      success: true,
      coverImageUrl: note.coverImageUrl,
    });
  } catch (error) {
    console.error("Seller cover image upload failed:", error.message);
    return fail(res, 500, "Unable to upload the cover image.");
  }
}

export async function deleteNoteCover(req: ApiRequest, res: ApiReply) {
  if (!mongoose.isValidObjectId(req.params.noteId)) {
    return fail(res, 404, "Note not found.");
  }
  try {
    const note = await Note.findOne({
      _id: req.params.noteId,
      sellerId: req.userId,
      status: { $ne: "archived" },
    }).select("+coverImagePublicId");
    if (!note) return fail(res, 404, "Note not found.");

    if (note.coverImagePublicId) {
      if (!hasCloudinaryConfig()) {
        return fail(res, 503, "Cloudinary storage is not configured on the server.");
      }
      const result = await cloudinary.uploader.destroy(note.coverImagePublicId, {
        resource_type: "image",
        invalidate: true,
      });
      if (result.result !== "ok" && result.result !== "not found") {
        console.error("Cloudinary did not confirm cover image deletion:", result.result);
        return fail(res, 502, "Unable to remove the cover image. Try again.");
      }
    }
    note.coverImageUrl = null;
    note.coverImagePublicId = null;
    await note.save();
    await invalidateCatalogCache();
    return res.send({ success: true });
  } catch (error) {
    console.error("Seller cover image removal failed:", error.message);
    return fail(res, 500, "Unable to remove the cover image.");
  }
}

export async function uploadNoteDemoFile(req: ApiRequest, res: ApiReply) {
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) return fail(res, 400, "Choose a demo PDF to upload.");
  if (!mongoose.isValidObjectId(req.params.noteId)) return fail(res, 404, "Note not found.");
  if (req.body.length > maxNoteSize) return fail(res, 413, "Demo PDFs must be 10 MB or smaller.");
  if (req.body.subarray(0, 5).toString("ascii") !== "%PDF-") return fail(res, 415, "Only valid PDF files are accepted.");
  if (!hasCloudinaryConfig()) return fail(res, 503, "Cloudinary storage is not configured on the server.");

  let pageCount;
  try {
    const demoPdf = await PDFDocument.load(req.body);
    pageCount = demoPdf.getPageCount();
  } catch {
    return fail(res, 415, "The demo file could not be read as a PDF.");
  }
  if (pageCount < 1 || pageCount > 5) return fail(res, 400, "A demo PDF can contain 1 to 5 pages.");

  try {
    const note = await Note.findOne({ _id: req.params.noteId, sellerId: req.userId, status: "published" })
      .select("title demoPageCount demoFileSize +demoCloudinaryPublicId +demoCloudinaryAssetId");
    if (!note) return fail(res, 404, "Published note not found.");

    const publicId = `note-demos/${req.userId}/${crypto.randomUUID()}.pdf`;
    const uploadResult = await new Promise<any>((resolve, reject) => {
      const cloudinaryStream = cloudinary.uploader.upload_stream(
        {
          resource_type: "raw",
          type: "authenticated",
          public_id: publicId,
          overwrite: false,
          unique_filename: false,
          use_filename: false,
        },
        (error, result) => (error ? reject(error) : resolve(result)),
      );
      cloudinaryStream.on("error", reject);
      Readable.from([req.body]).on("error", reject).pipe(cloudinaryStream);
    });

    const oldPublicId = note.demoCloudinaryPublicId;
    note.demoCloudinaryPublicId = uploadResult.public_id;
    note.demoCloudinaryAssetId = uploadResult.asset_id;
    note.demoFileSize = req.body.length;
    note.demoPageCount = pageCount;
    try {
      await note.save();
    } catch (error) {
      await cloudinary.uploader.destroy(uploadResult.public_id, {
        resource_type: "raw", type: "authenticated",
      }).catch(() => {});
      throw error;
    }
    await invalidateCatalogCache();
    if (oldPublicId) {
      void invalidateNoteRawPdfCache(note._id.toString());
      void invalidateNoteWatermarkCache(note._id.toString());
      await cloudinary.uploader.destroy(oldPublicId, {
        resource_type: "raw", type: "authenticated", invalidate: true,
      }).catch((error) => console.error("Unable to remove replaced demo PDF:", error.message));
    }
    void warmRawPdfCache("demo", note._id.toString(), note.demoCloudinaryPublicId, req.body);
    return res.send({ success: true, demoPageCount: pageCount, demoFileSize: note.demoFileSize });
  } catch (error) {
    console.error("Seller demo PDF upload failed:", error.message);
    return fail(res, 500, "Unable to upload the demo PDF.");
  }
}

export async function uploadNoteFile(req: ApiRequest, res: ApiReply) {
  if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
    return fail(res, 400, "Choose a PDF file to upload.");
  }
  if (!mongoose.isValidObjectId(req.params.noteId)) {
    return fail(res, 404, "Note not found.");
  }
  if (req.body.length > maxNoteSize) {
    return fail(res, 413, "PDF files must be 10 MB or smaller.");
  }
  if (req.body.subarray(0, 5).toString("ascii") !== "%PDF-") {
    return fail(res, 415, "Only valid PDF files are accepted.");
  }
  if (!hasCloudinaryConfig()) {
    return fail(res, 503, "Cloudinary storage is not configured on the server.");
  }

  try {
    const note = await Note.findOne({ _id: req.params.noteId, sellerId: req.userId })
      .select("+cloudinaryPublicId +cloudinaryAssetId status");
    if (!note) return fail(res, 404, "Note not found.");

    if (note.cloudinaryPublicId && await Order.exists({
      noteId: note._id,
      status: { $in: ["pending", "completed"] },
    })) {
      return fail(res, 409, "This note has an active or completed order and its PDF cannot be replaced.");
    }

    const publicId = `notes/${req.userId}/${crypto.randomUUID()}.pdf`;
    const uploadResult = await new Promise<any>((resolve, reject) => {
      const cloudinaryStream = cloudinary.uploader.upload_stream(
        {
          resource_type: "raw",
          type: "authenticated",
          public_id: publicId,
          overwrite: false,
          unique_filename: false,
          use_filename: false,
        },
        (error, result) => (error ? reject(error) : resolve(result)),
      );
      cloudinaryStream.on("error", reject);
      Readable.from([req.body]).on("error", reject).pipe(cloudinaryStream);
    });

    const oldPublicId = note.cloudinaryPublicId;
    note.cloudinaryPublicId = uploadResult.public_id;
    note.cloudinaryAssetId = uploadResult.asset_id;
    note.fileSize = req.body.length;
    note.status = "published";
    try {
      await note.save();
    } catch (error) {
      await cloudinary.uploader.destroy(uploadResult.public_id, {
        resource_type: "raw",
        type: "authenticated",
      }).catch(() => {});
      throw error;
    }
    await invalidateCatalogCache();

    if (oldPublicId) {
      void invalidateNoteRawPdfCache(note._id.toString());
      void invalidateNoteWatermarkCache(note._id.toString());
      await cloudinary.uploader.destroy(oldPublicId, {
        resource_type: "raw",
        type: "authenticated",
        invalidate: true,
      }).catch((error) => {
        console.error("Unable to remove replaced Cloudinary note:", error.message);
      });
    }
    void warmRawPdfCache("note", note._id.toString(), note.cloudinaryPublicId, req.body);

    return res.send({
      success: true,
      note: {
        id: note._id,
        title: note.title,
        status: note.status,
        fileSize: note.fileSize,
      },
    });
  } catch (error) {
    console.error("Seller note upload failed:", error.message);
    return fail(res, 500, "Unable to upload the PDF.");
  }
}

export async function deleteNote(req: ApiRequest, res: ApiReply) {
  if (!mongoose.isValidObjectId(req.params.noteId)) {
    return fail(res, 404, "Note not found.");
  }
  try {
    const note = await Note.findOne({
      _id: req.params.noteId,
      sellerId: req.userId,
    }).select("+cloudinaryPublicId +cloudinaryAssetId +demoCloudinaryPublicId +demoCloudinaryAssetId +coverImagePublicId");
    if (!note) return fail(res, 404, "Note not found.");

    const hasOrders = await Order.exists({
      noteId: note._id,
      status: { $in: ["pending", "completed"] },
    });

    if (hasOrders) {
      note.status = "archived";
      note.demoPageCount = 0;
      const demoPublicId = note.demoCloudinaryPublicId;
      const coverPublicId = note.coverImagePublicId;
      note.demoCloudinaryPublicId = null;
      note.demoCloudinaryAssetId = null;
      note.demoFileSize = null;
      note.coverImagePublicId = null;
      note.coverImageUrl = null;
      await note.save();
      if (demoPublicId && hasCloudinaryConfig()) {
        await cloudinary.uploader.destroy(demoPublicId, {
          resource_type: "raw", type: "authenticated", invalidate: true,
        }).catch((error) => console.error("Unable to remove archived demo PDF:", error.message));
      }
      if (coverPublicId && hasCloudinaryConfig()) {
        await cloudinary.uploader.destroy(coverPublicId, {
          resource_type: "image", invalidate: true,
        }).catch((error) => console.error("Unable to remove archived cover image:", error.message));
      }
      await Promise.all([
        invalidateCatalogCache(),
        invalidateNoteRawPdfCache(note._id.toString()),
        invalidateNoteWatermarkCache(note._id.toString()),
      ]);
      return res.send({
        success: true,
        archived: true,
        message: "Note removed from the marketplace. Existing buyers keep access to their purchase.",
      });
    }

    if (note.cloudinaryPublicId) {
      if (!hasCloudinaryConfig()) {
        return fail(res, 503, "Cloudinary storage is not configured on the server.");
      }

      const result = await cloudinary.uploader.destroy(note.cloudinaryPublicId, {
        resource_type: "raw",
        type: "authenticated",
        invalidate: true,
      });
      if (result.result !== "ok" && result.result !== "not found") {
        console.error("Cloudinary did not confirm note deletion:", result.result);
        return fail(res, 502, "Unable to remove the note file. Try again.");
      }
    }

    if (note.demoCloudinaryPublicId) {
      if (!hasCloudinaryConfig()) {
        return fail(res, 503, "Cloudinary storage is not configured on the server.");
      }
      const result = await cloudinary.uploader.destroy(note.demoCloudinaryPublicId, {
        resource_type: "raw",
        type: "authenticated",
        invalidate: true,
      });
      if (result.result !== "ok" && result.result !== "not found") {
        console.error("Cloudinary did not confirm demo deletion:", result.result);
        return fail(res, 502, "Unable to remove the demo file. Try again.");
      }
    }

    if (note.coverImagePublicId) {
      if (!hasCloudinaryConfig()) {
        return fail(res, 503, "Cloudinary storage is not configured on the server.");
      }
      const result = await cloudinary.uploader.destroy(note.coverImagePublicId, {
        resource_type: "image",
        invalidate: true,
      });
      if (result.result !== "ok" && result.result !== "not found") {
        console.error("Cloudinary did not confirm cover image deletion:", result.result);
        return fail(res, 502, "Unable to remove the cover image. Try again.");
      }
    }

    await Note.deleteOne({ _id: note._id, sellerId: req.userId });
    await Promise.all([
      invalidateCatalogCache(),
      invalidateNoteRawPdfCache(note._id.toString()),
      invalidateNoteWatermarkCache(note._id.toString()),
    ]);
    return res.send({ success: true, message: "Note deleted." });
  } catch (error) {
    console.error("Seller note deletion failed:", error.message);
    return fail(res, 500, "Unable to delete the note.");
  }
}

export async function downloadNoteFile(req: ApiRequest, res: ApiReply) {
  if (!mongoose.isValidObjectId(req.params.noteId)) {
    return fail(res, 404, "Note file not found.");
  }
  if (!hasCloudinaryConfig()) {
    return fail(res, 503, "Cloudinary storage is not configured on the server.");
  }
  try {
    const note = await Note.findOne({ _id: req.params.noteId, sellerId: req.userId })
      .select("title +cloudinaryPublicId")
      .lean();
    if (!note?.cloudinaryPublicId) return fail(res, 404, "Note file not found.");

    const downloadUrl = cloudinary.utils.private_download_url(
      note.cloudinaryPublicId,
      "pdf",
      {
        resource_type: "raw",
        type: "authenticated",
        attachment: true,
        expires_at: Math.floor(Date.now() / 1000) + 5 * 60,
      },
    );
    res.header("Cache-Control", "private, no-store");
    return res.redirect(downloadUrl, 302);
  } catch (error) {
    console.error("Seller note download failed:", error.message);
    return fail(res, 500, "Unable to download the PDF.");
  }
}

export async function getOrders(req: ApiRequest, res: ApiReply) {
  try {
    const orders = await Order.find({ sellerId: req.userId })
      .sort({ createdAt: -1 })
      .limit(200)
      .populate("buyerId", "username displayName")
      .populate("noteId", "title")
      .lean();
    return res.send({ success: true, orders });
  } catch (error) {
    console.error("Seller orders request failed:", error.message);
    return fail(res, 500, "Unable to load orders.");
  }
}

export async function getPayments(req: ApiRequest, res: ApiReply) {
  try {
    const sellerId = new mongoose.Types.ObjectId(req.userId);
    const requestedPage = Number.parseInt(req.query.page, 10) || 1;
    const page = Number.isSafeInteger(requestedPage) ? Math.max(1, Math.min(requestedPage, 1000000)) : 1;
    const pageSize = 50;
    const [summary, payments] = await Promise.all([
      Payment.aggregate([
        { $match: { sellerId } },
        {
          $group: {
            _id: null,
            completedPaise: {
              $sum: { $cond: [{ $eq: ["$status", "completed"] }, "$amountPaise", 0] },
            },
            pendingPaise: {
              $sum: { $cond: [{ $eq: ["$status", "pending"] }, "$amountPaise", 0] },
            },
            transactionCount: { $sum: 1 },
          },
        },
      ]),
      Payment.find({ sellerId: req.userId })
        .select("orderId buyerId amountPaise paymentMethod status createdAt updatedAt")
        .sort({ createdAt: -1 })
        .limit(pageSize)
        .skip((page - 1) * pageSize)
        .populate("buyerId", "username displayName email")
        .populate({
          path: "orderId",
          select: "buyerId noteId status",
          populate: [
            { path: "buyerId", select: "username displayName email" },
            { path: "noteId", select: "title subject" },
          ],
        })
        .lean(),
    ]);

    const totalCount = summary[0]?.transactionCount ?? 0;

    return res.send({
      success: true,
      summary: summary[0] ?? { completedPaise: 0, pendingPaise: 0, transactionCount: 0 },
      payments,
      pagination: {
        page,
        pageSize,
        totalCount,
        totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
      },
    });
  } catch (error) {
    console.error("Seller payments request failed:", error.message);
    return fail(res, 500, "Unable to load payments.");
  }
}

export async function updateProfile(req: ApiRequest, res: ApiReply) {
  const username = typeof req.body.username === "string" ? req.body.username.trim() : "";
  const displayName = typeof req.body.displayName === "string" ? req.body.displayName.trim() : "";
  if (!/^[a-zA-Z0-9_]{3,30}$/.test(username)) {
    return fail(res, 400, "Username must be 3-30 letters, numbers, or underscores.");
  }
  if (!displayName || displayName.length > 80) {
    return fail(res, 400, "Display name must be 1-80 characters.");
  }

  try {
    const user = await User.findById(req.userId);
    if (!user || user.role !== "seller") return fail(res, 404, "Seller account not found.");
    user.username = username;
    user.displayName = displayName;
    await user.save();
    void invalidateUserAuthCache(req.userId);
    void invalidateCatalogCache();
    return res.send({ success: true, user: publicProfile(user) });
  } catch (error) {
    if (error?.code === 11000) return fail(res, 409, "That username is already in use.");
    console.error("Seller profile update failed:", error.message);
    return fail(res, 500, "Unable to save profile changes.");
  }
}

export async function createSupportTicket(req: ApiRequest, res: ApiReply) {
  const subject = typeof req.body.subject === "string" ? req.body.subject.trim() : "";
  const message = typeof req.body.message === "string" ? req.body.message.trim() : "";
  if (!subject || subject.length > 120 || /[\r\n\u0000-\u001f]/.test(subject)) {
    return fail(res, 400, "Subject must be 1-120 characters and contain no line breaks.");
  }
  if (!message || message.length > 5000) return fail(res, 400, "Message must be 1-5000 characters.");

  try {
    const ticket = await SupportTicket.create({ userId: req.userId, subject, message });
    let notificationSent = false;
    try {
      const user = await User.findById(req.userId).select("username email").lean();
      if (process.env.SUPPORT_EMAIL && user) {
        await sendSupportMail({
          ticketId: ticket._id.toString(),
          username: user.username,
          email: user.email,
          subject,
          message,
        });
        notificationSent = true;
      }
    } catch (notificationError) {
      console.error("Support email delivery failed:", notificationError.message);
    }
    return res.code(201).send({
      success: true,
      ticket: { id: ticket._id, status: ticket.status, createdAt: ticket.createdAt },
      message: notificationSent
        ? "Your support request was sent to customer service."
        : "Your support request was saved. Support email notifications are unavailable.",
    });
  } catch (error) {
    console.error("Support request failed:", error.message);
    return fail(res, 500, "Unable to submit your support request.");
  }
}
