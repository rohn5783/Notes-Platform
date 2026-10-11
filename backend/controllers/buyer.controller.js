import mongoose from "mongoose";
import { v2 as cloudinary } from "cloudinary";
import Note from "../model/note.model.js";
import Order from "../model/order.model.js";
import Payment from "../model/payment.model.js";
import User from "../model/user.model.js";
import SupportTicket from "../model/support-ticket.model.js";
import {
  getCachedJson,
  PUBLISHED_CATALOG_CACHE_KEY,
  PUBLISHED_CATALOG_CACHE_TTL_SECONDS,
  setCachedJson,
} from "../config/redis.js";
import { sendSupportMail } from "../config/mailer.js";
import {
  getRazorpayClient,
  hasRazorpayConfig,
  verifyRazorpayCheckoutSignature,
  verifyRazorpayWebhookSignature,
} from "../config/razorpay.js";

const cloudinaryConfig = {
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true,
};
cloudinary.config(cloudinaryConfig);

const hasCloudinaryConfig = () => Boolean(
  cloudinaryConfig.cloud_name && cloudinaryConfig.api_key && cloudinaryConfig.api_secret,
);
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const razorpayKeyId = () => process.env.RAZORPAY_KEY_ID;

function checkoutPayload(order, note) {
  return {
    success: true,
    checkout: {
      orderId: order._id,
      razorpayOrderId: order.razorpayOrderId,
      keyId: razorpayKeyId(),
      amount: order.amountCents,
      originalAmount: order.originalAmountCents ?? note.priceCents,
      promoCode: order.promoCode || null,
      discountPercent: order.promoCode ? note.discountPercent : null,
      currency: "INR",
      noteTitle: note.title,
    },
  };
}

export async function createNoteCheckout(req, res) {
  const { noteId } = req.params;
  const idempotencyKey = req.get("Idempotency-Key");
  if (!mongoose.isValidObjectId(noteId)) return fail(res, 404, "Note not found.");
  if (typeof idempotencyKey !== "string" || !/^[a-f0-9-]{36}$/i.test(idempotencyKey)) {
    return fail(res, 400, "A valid checkout request key is required. Please retry.");
  }

  try {
    const note = await Note.findOne({ _id: noteId, status: "published" })
      .select("title priceCents promoCode discountPercent sellerId +cloudinaryPublicId")
      .lean();
    if (!note?.cloudinaryPublicId) return fail(res, 404, "Published note not found.");

    const submittedPromoCode = typeof req.body?.promoCode === "string"
      ? req.body.promoCode.trim().toUpperCase()
      : "";
    if (submittedPromoCode && !/^[A-Z0-9_-]{3,32}$/.test(submittedPromoCode)) {
      return fail(res, 400, "Enter a valid promo code.");
    }
    if (submittedPromoCode && submittedPromoCode !== note.promoCode) {
      return fail(res, 400, "That promo code is not valid for this note.");
    }
    if (submittedPromoCode && !Number.isInteger(note.discountPercent)) {
      return fail(res, 400, "This note does not have an active promo discount.");
    }
    const originalAmountCents = note.priceCents;
    const amountCents = submittedPromoCode
      ? Math.floor(originalAmountCents * (100 - note.discountPercent) / 100)
      : originalAmountCents;

    const priorRequest = await Order.findOne({ buyerId: req.userId, idempotencyKey })
      .select("+razorpayOrderId +activeCheckoutKey +checkoutReady")
      .lean();
    if (priorRequest) {
      if (priorRequest.noteId.toString() !== noteId) {
        return fail(res, 409, "This checkout request key has already been used.");
      }
      if (priorRequest.status === "completed") {
        return res.json({ success: true, purchased: true, orderId: priorRequest._id });
      }
      if (
        priorRequest.amountCents !== amountCents ||
        (priorRequest.promoCode || null) !== (submittedPromoCode || null)
      ) {
        return fail(res, 409, "An earlier checkout is still active for this note. Re-enter its original promo code to continue.");
      }
      if (priorRequest.razorpayOrderId && priorRequest.checkoutReady) {
        return res.json(checkoutPayload(priorRequest, note));
      }
      return fail(res, 409, "Your checkout is being prepared. Please retry shortly.");
    }

    const completedPurchase = await Order.findOne({
      buyerId: req.userId,
      noteId,
      status: "completed",
    }).select("_id").lean();
    if (completedPurchase) {
      return res.json({ success: true, purchased: true, orderId: completedPurchase._id });
    }

    const activeCheckoutKey = `${req.userId}:${noteId}`;
    const existingCheckout = await Order.findOne({
      buyerId: req.userId,
      noteId,
      status: "pending",
      activeCheckoutKey,
    }).select("+razorpayOrderId +activeCheckoutKey +checkoutReady").lean();
    if (existingCheckout) {
      if (
        existingCheckout.amountCents !== amountCents ||
        (existingCheckout.promoCode || null) !== (submittedPromoCode || null)
      ) {
        return fail(res, 409, "An earlier checkout is still active for this note. Re-enter its original promo code to continue.");
      }
      if (existingCheckout.razorpayOrderId && existingCheckout.checkoutReady) {
        return res.json(checkoutPayload(existingCheckout, note));
      }
      return fail(res, 409, "Your checkout is being prepared. Please retry shortly.");
    }

    if (amountCents > 0 && !hasRazorpayConfig()) {
      return fail(res, 503, "Razorpay checkout is not configured on the server.");
    }

    const order = await Order.create({
      buyerId: req.userId,
      sellerId: note.sellerId,
      noteId: note._id,
      amountCents,
      originalAmountCents,
      promoCode: submittedPromoCode || null,
      status: amountCents === 0 ? "completed" : "pending",
      idempotencyKey,
      ...(amountCents === 0 ? {} : { activeCheckoutKey }),
    });

    if (amountCents === 0) {
      return res.json({ success: true, purchased: true, orderId: order._id });
    }

    try {
      const razorpayOrder = await getRazorpayClient().orders.create({
        amount: amountCents,
        currency: "INR",
        receipt: order._id.toString(),
        notes: { orderId: order._id.toString(), noteId: note._id.toString() },
      });
      order.razorpayOrderId = razorpayOrder.id;
      await order.save();
      await Payment.create({
        sellerId: note.sellerId,
        orderId: order._id,
        buyerId: req.userId,
        amountCents,
        status: "pending",
        providerOrderId: razorpayOrder.id,
      });
      order.checkoutReady = true;
      await order.save();
      return res.status(201).json(checkoutPayload(order, note));
    } catch (error) {
      console.error("Razorpay order creation failed:", error.message);
      await Payment.deleteOne({ orderId: order._id }).catch(() => {});
      await Order.deleteOne({ _id: order._id, buyerId: req.userId }).catch(() => {});
      return fail(res, 502, "Unable to start checkout. Please try again.");
    }
  } catch (error) {
    if (error?.code === 11000) {
      return fail(res, 409, "A checkout for this note is already being prepared. Please retry.");
    }
    console.error("Buyer checkout request failed:", error.message);
    return fail(res, 500, "Unable to start checkout.");
  }
}

export async function verifyNoteCheckout(req, res) {
  const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = req.body;
  if (
    typeof razorpayOrderId !== "string" || !/^order_[a-zA-Z0-9]+$/.test(razorpayOrderId) ||
    typeof razorpayPaymentId !== "string" || !/^pay_[a-zA-Z0-9]+$/.test(razorpayPaymentId) ||
    typeof razorpaySignature !== "string" || !/^[a-f0-9]{64}$/i.test(razorpaySignature)
  ) {
    return fail(res, 400, "The payment confirmation is invalid.");
  }
  if (!hasRazorpayConfig()) return fail(res, 503, "Razorpay is not configured on the server.");

  try {
    const order = await Order.findOne({ buyerId: req.userId, razorpayOrderId })
      .select("+razorpayOrderId +razorpayPaymentId +activeCheckoutKey")
      .lean();
    if (!order) return fail(res, 404, "Checkout order not found.");
    if (order.status === "completed") {
      return res.json({ success: true, status: "completed", orderId: order._id });
    }
    if (!verifyRazorpayCheckoutSignature(order.razorpayOrderId, razorpayPaymentId, razorpaySignature)) {
      return fail(res, 400, "Payment signature verification failed.");
    }

    const razorpay = getRazorpayClient();
    let providerPayment = await razorpay.payments.fetch(razorpayPaymentId);
    if (
      providerPayment.order_id !== order.razorpayOrderId ||
      providerPayment.amount !== order.amountCents ||
      providerPayment.currency !== "INR"
    ) {
      return fail(res, 400, "The payment does not match this order.");
    }

    if (providerPayment.status === "captured") {
      await recordCapturedPayment(providerPayment);
      return res.json({ success: true, status: "completed", orderId: order._id });
    }
    if (providerPayment.status === "authorized") {
      providerPayment = await razorpay.payments.capture(
        razorpayPaymentId,
        order.amountCents,
        "INR",
      );
      if (providerPayment.status === "captured") {
        await recordCapturedPayment(providerPayment);
        return res.json({ success: true, status: "completed", orderId: order._id });
      }
    }
    if (providerPayment.status === "failed") {
      await recordFailedPayment(providerPayment);
      return res.status(202).json({ success: true, status: "failed", orderId: order._id });
    }
    return res.status(202).json({ success: true, status: "pending", orderId: order._id });
  } catch (error) {
    console.error("Razorpay payment verification failed:", error.message);
    return fail(res, 502, "Unable to confirm payment status yet. Your purchase will update when Razorpay confirms it.");
  }
}

export async function razorpayWebhook(req, res) {
  const signature = req.get("x-razorpay-signature");
  if (!Buffer.isBuffer(req.body) || !process.env.RAZORPAY_WEBHOOK_SECRET) {
    return fail(res, 503, "Razorpay webhook is not configured.");
  }
  if (!verifyRazorpayWebhookSignature(req.body, signature)) {
    return fail(res, 400, "Invalid webhook signature.");
  }

  try {
    const event = JSON.parse(req.body.toString("utf8"));
    const payment = event?.payload?.payment?.entity;
    if (event.event === "payment.captured" && payment) {
      await recordCapturedPayment(payment);
    } else if (event.event === "payment.authorized" && payment) {
      await captureAuthorizedPayment(payment);
    } else if (event.event === "payment.failed" && payment) {
      await recordFailedPayment(payment);
    }
    return res.status(200).json({ success: true });
  } catch (error) {
    console.error("Razorpay webhook processing failed:", error.message);
    return fail(res, 500, "Unable to process webhook event.");
  }
}

async function captureAuthorizedPayment(providerPayment) {
  if (
    providerPayment?.status !== "authorized" || !providerPayment.order_id ||
    !providerPayment.id || providerPayment.currency !== "INR"
  ) return;
  const order = await Order.findOne({ razorpayOrderId: providerPayment.order_id })
    .select("+razorpayOrderId");
  if (!order || order.amountCents !== providerPayment.amount) return;

  const capturedPayment = await getRazorpayClient().payments.capture(
    providerPayment.id,
    order.amountCents,
    "INR",
  );
  if (capturedPayment.status === "captured") await recordCapturedPayment(capturedPayment);
}

async function recordCapturedPayment(providerPayment) {
  if (
    !providerPayment?.order_id || !providerPayment?.id ||
    providerPayment.status !== "captured" || providerPayment.currency !== "INR"
  ) return;

  const order = await Order.findOne({ razorpayOrderId: providerPayment.order_id })
    .select("+razorpayOrderId +activeCheckoutKey");
  if (!order || order.amountCents !== providerPayment.amount) return;

  await Payment.findOneAndUpdate(
    { providerOrderId: providerPayment.order_id },
    {
      $set: {
        sellerId: order.sellerId,
        orderId: order._id,
        buyerId: order.buyerId,
        amountCents: providerPayment.amount,
        status: "completed",
        paymentMethod: providerPayment.method || null,
        providerOrderId: providerPayment.order_id,
        providerReference: providerPayment.id,
      },
    },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
  );
  await Order.updateOne(
    { _id: order._id, status: { $ne: "completed" } },
    {
      $set: { status: "completed", razorpayPaymentId: providerPayment.id },
      $unset: { activeCheckoutKey: 1 },
    },
  );
}

async function recordFailedPayment(providerPayment) {
  if (!providerPayment?.order_id || !providerPayment?.id) return;
  const order = await Order.findOne({ razorpayOrderId: providerPayment.order_id })
    .select("+razorpayOrderId");
  if (!order || providerPayment.amount !== order.amountCents || providerPayment.currency !== "INR") return;

  const existingPayment = await Payment.findOne({ providerOrderId: providerPayment.order_id })
    .select("+providerOrderId +providerReference");
  if (existingPayment?.status === "completed") return;

  const update = {
    sellerId: order.sellerId,
    orderId: order._id,
    buyerId: order.buyerId,
    amountCents: order.amountCents,
    status: "failed",
    paymentMethod: providerPayment.method || null,
    providerOrderId: providerPayment.order_id,
    providerReference: providerPayment.id,
  };
  if (existingPayment) {
    await Payment.updateOne({ _id: existingPayment._id, status: { $ne: "completed" } }, { $set: update });
    return;
  }

  try {
    await Payment.create(update);
  } catch (error) {
    if (error?.code !== 11000) throw error;
    const racedPayment = await Payment.findOne({ providerOrderId: providerPayment.order_id });
    if (racedPayment && racedPayment.status !== "completed") {
      await Payment.updateOne({ _id: racedPayment._id, status: { $ne: "completed" } }, { $set: update });
    }
  }
}

function publicProfile(user) {
  return {
    id: user._id,
    username: user.username,
    displayName: user.displayName || user.username,
    email: user.email,
    role: user.role,
  };
}

export async function getCatalog(_req, res) {
  try {
    const cachedCatalog = await getCachedJson(PUBLISHED_CATALOG_CACHE_KEY);
    if (cachedCatalog) return res.json(cachedCatalog);

    const notes = await Note.find({
      status: "published",
      cloudinaryPublicId: { $ne: null },
    })
      .select("title subject description priceCents discountPercent fileSize createdAt sellerId")
      .populate("sellerId", "username displayName")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    const catalog = { success: true, notes };
    await setCachedJson(
      PUBLISHED_CATALOG_CACHE_KEY,
      catalog,
      PUBLISHED_CATALOG_CACHE_TTL_SECONDS,
    );
    return res.json(catalog);
  } catch (error) {
    console.error("Buyer catalog request failed:", error.message);
    return fail(res, 500, "Unable to load available notes.");
  }
}

export async function getBuyerOrders(req, res) {
  try {
    const requestedPage = Number.parseInt(req.query.page, 10) || 1;
    const page = Number.isSafeInteger(requestedPage) ? Math.max(1, Math.min(requestedPage, 1000000)) : 1;
    const pageSize = 100;
    const [orders, summary, totalCount, completedNoteIds] = await Promise.all([
      Order.find({ buyerId: req.userId })
        .sort({ createdAt: -1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .populate("noteId", "title subject")
        .populate("sellerId", "username displayName")
        .lean(),
      Order.aggregate([
        { $match: { buyerId: new mongoose.Types.ObjectId(req.userId) } },
        {
          $group: {
            _id: null,
            completedCount: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
            totalPaidCents: {
              $sum: { $cond: [{ $eq: ["$status", "completed"] }, "$amountCents", 0] },
            },
            orderCount: { $sum: 1 },
          },
        },
      ]),
      Order.countDocuments({ buyerId: req.userId }),
      Order.distinct("noteId", { buyerId: req.userId, status: "completed" }),
    ]);
    return res.json({
      success: true,
      orders,
      purchasedNoteIds: completedNoteIds.map((noteId) => noteId.toString()),
      summary: summary[0] ?? { completedCount: 0, totalPaidCents: 0, orderCount: 0 },
      pagination: {
        page,
        pageSize,
        totalCount,
        totalPages: Math.max(1, Math.ceil(totalCount / pageSize)),
      },
    });
  } catch (error) {
    console.error("Buyer orders request failed:", error.message);
    return fail(res, 500, "Unable to load your purchases.");
  }
}

export async function downloadPurchasedNote(req, res) {
  if (!mongoose.isValidObjectId(req.params.noteId)) {
    return fail(res, 404, "Purchased note not found.");
  }
  if (!hasCloudinaryConfig()) {
    return fail(res, 503, "Cloudinary storage is not configured on the server.");
  }

  try {
    const purchase = await Order.exists({
      buyerId: req.userId,
      noteId: req.params.noteId,
      status: "completed",
    });
    if (!purchase) return fail(res, 403, "A completed purchase is required to download this note.");

    const note = await Note.findOne({ _id: req.params.noteId, status: "published" })
      .select("+cloudinaryPublicId")
      .lean();
    if (!note?.cloudinaryPublicId) return fail(res, 404, "Purchased note file not found.");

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
    res.set("Cache-Control", "private, no-store");
    return res.redirect(302, downloadUrl);
  } catch (error) {
    console.error("Buyer note download failed:", error.message);
    return fail(res, 500, "Unable to download the note.");
  }
}

export async function updateBuyerProfile(req, res) {
  const username = typeof req.body.username === "string" ? req.body.username.trim() : "";
  const displayName = typeof req.body.displayName === "string" ? req.body.displayName.trim() : "";
  if (!/^[a-zA-Z0-9_]{3,30}$/.test(username)) {
    return fail(res, 400, "Username must be 3-30 letters, numbers, or underscores.");
  }
  if (!displayName || displayName.length > 80) {
    return fail(res, 400, "Display name must be 1-80 characters.");
  }

  try {
    const user = await User.findOne({ _id: req.userId, role: "buyer" });
    if (!user) return fail(res, 404, "Buyer account not found.");
    user.username = username;
    user.displayName = displayName;
    await user.save();
    return res.json({ success: true, user: publicProfile(user) });
  } catch (error) {
    if (error?.code === 11000) return fail(res, 409, "That username is already in use.");
    console.error("Buyer profile update failed:", error.message);
    return fail(res, 500, "Unable to save profile changes.");
  }
}

export async function createBuyerSupportTicket(req, res) {
  const subject = typeof req.body.subject === "string" ? req.body.subject.trim() : "";
  const message = typeof req.body.message === "string" ? req.body.message.trim() : "";
  if (!subject || subject.length > 120 || /[\r\n\u0000-\u001f]/.test(subject)) {
    return fail(res, 400, "Subject must be 1-120 characters and contain no line breaks.");
  }
  if (!message || message.length > 5000) {
    return fail(res, 400, "Message must be 1-5000 characters.");
  }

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
      console.error("Buyer support email delivery failed:", notificationError.message);
    }

    return res.status(201).json({
      success: true,
      ticket: { id: ticket._id, status: ticket.status, createdAt: ticket.createdAt },
      message: notificationSent
        ? "Your support request was sent to customer service."
        : "Your support request was saved. Support email notifications are unavailable.",
    });
  } catch (error) {
    console.error("Buyer support request failed:", error.message);
    return fail(res, 500, "Unable to submit your support request.");
  }
}
