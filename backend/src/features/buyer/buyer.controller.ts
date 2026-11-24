import type { ApiRequest, ApiReply } from "../../types/api.js";
import { getHeader } from "../../types/api.js";
import mongoose from "mongoose";
import cloudinary, { hasCloudinaryConfig } from "../../config/cloudinary.js";
import Note from "../notes/note.model.js";
import Order from "../orders/order.model.js";
import Payment from "../orders/payment.model.js";
import User from "../auth/user.model.js";
import SupportTicket from "../support/support-ticket.model.js";
import {
  getCachedJson,
  PUBLISHED_CATALOG_CACHE_KEY,
  PUBLISHED_CATALOG_CACHE_TTL_SECONDS,
  setCachedJson,
} from "../../config/redis.js";
import { sendSupportMail } from "../../config/mailer.js";
import {
  getRazorpayClient,
  hasRazorpayConfig,
  verifyRazorpayCheckoutSignature,
  verifyRazorpayWebhookSignature,
} from "../../config/razorpay.js";

const fail = (res: ApiReply, status: number, message: string) => res.code(status).send({ success: false, message });
const razorpayKeyId = () => process.env.RAZORPAY_KEY_ID;

function checkoutPayload(order, note) {
  return {
    success: true,
    checkout: {
      orderId: order._id,
      razorpayOrderId: order.razorpayOrderId,
      keyId: razorpayKeyId(),
      amount: order.amountPaise,
      originalAmount: order.originalAmountPaise ?? note.pricePaise,
      promoCode: order.promoCode || null,
      discountPercent: order.promoCode ? note.discountPercent : null,
      currency: "INR",
      noteTitle: note.title,
    },
  };
}

export async function createNoteCheckout(req: ApiRequest, res: ApiReply) {
  const { noteId } = req.params;
  const idempotencyKey = getHeader(req, "Idempotency-Key");
  if (!mongoose.isValidObjectId(noteId)) return fail(res, 404, "Note not found.");
  if (typeof idempotencyKey !== "string" || !/^[a-f0-9-]{36}$/i.test(idempotencyKey)) {
    return fail(res, 400, "A valid checkout request key is required. Please retry.");
  }

  try {
    const note = await Note.findOne({ _id: noteId, status: "published" })
      .select("title pricePaise promoCode discountPercent sellerId +cloudinaryPublicId")
      .lean();
    if (!note?.cloudinaryPublicId) return fail(res, 404, "Published note not found.");
    if (note.sellerId?.toString() === req.userId) {
      return fail(res, 403, "You cannot purchase your own note.");
    }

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
    const originalAmountPaise = note.pricePaise;
    const amountPaise = submittedPromoCode
      ? Math.floor(originalAmountPaise * (100 - note.discountPercent) / 100)
      : originalAmountPaise;

    const priorRequest = await Order.findOne({ buyerId: req.userId, idempotencyKey })
      .select("+razorpayOrderId +activeCheckoutKey +checkoutReady")
      .lean();
    if (priorRequest) {
      if (priorRequest.noteId.toString() !== noteId) {
        return fail(res, 409, "This checkout request key has already been used.");
      }
      if (priorRequest.status === "completed") {
        return res.send({ success: true, purchased: true, orderId: priorRequest._id });
      }
      if (
        priorRequest.amountPaise !== amountPaise ||
        (priorRequest.promoCode || null) !== (submittedPromoCode || null)
      ) {
        return fail(res, 409, "An earlier checkout is still active for this note. Re-enter its original promo code to continue.");
      }
      if (priorRequest.razorpayOrderId && priorRequest.checkoutReady) {
        return res.send(checkoutPayload(priorRequest, note));
      }
      return fail(res, 409, "Your checkout is being prepared. Please retry shortly.");
    }

    const completedPurchase = await Order.findOne({
      buyerId: req.userId,
      noteId,
      status: "completed",
    }).select("_id").lean();
    if (completedPurchase) {
      return res.send({ success: true, purchased: true, orderId: completedPurchase._id });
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
        existingCheckout.amountPaise !== amountPaise ||
        (existingCheckout.promoCode || null) !== (submittedPromoCode || null)
      ) {
        return fail(res, 409, "An earlier checkout is still active for this note. Re-enter its original promo code to continue.");
      }
      if (existingCheckout.razorpayOrderId && existingCheckout.checkoutReady) {
        return res.send(checkoutPayload(existingCheckout, note));
      }
      return fail(res, 409, "Your checkout is being prepared. Please retry shortly.");
    }

    if (amountPaise > 0 && !hasRazorpayConfig()) {
      return fail(res, 503, "Razorpay checkout is not configured on the server.");
    }

    const order = await Order.create({
      buyerId: req.userId,
      sellerId: note.sellerId,
      noteId: note._id,
      amountPaise,
      originalAmountPaise,
      promoCode: submittedPromoCode || null,
      status: amountPaise === 0 ? "completed" : "pending",
      idempotencyKey,
      ...(amountPaise === 0 ? {} : { activeCheckoutKey }),
    });

    if (amountPaise === 0) {
      return res.send({ success: true, purchased: true, orderId: order._id });
    }

    try {
      const razorpayOrder = await getRazorpayClient().orders.create({
        amount: amountPaise,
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
        amountPaise,
        status: "pending",
        providerOrderId: razorpayOrder.id,
      });
      order.checkoutReady = true;
      await order.save();
      return res.code(201).send(checkoutPayload(order, note));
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

export async function verifyNoteCheckout(req: ApiRequest, res: ApiReply) {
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
      return res.send({ success: true, status: "completed", orderId: order._id });
    }
    if (!verifyRazorpayCheckoutSignature(order.razorpayOrderId, razorpayPaymentId, razorpaySignature)) {
      return fail(res, 400, "Payment signature verification failed.");
    }

    const razorpay = getRazorpayClient();
    let providerPayment = await razorpay.payments.fetch(razorpayPaymentId);
    if (
      providerPayment.order_id !== order.razorpayOrderId ||
      providerPayment.amount !== order.amountPaise ||
      providerPayment.currency !== "INR"
    ) {
      return fail(res, 400, "The payment does not match this order.");
    }

    if (providerPayment.status === "captured") {
      await fulfillOrder(razorpayOrderId, razorpayPaymentId, providerPayment);
      return res.send({ success: true, status: "completed", orderId: order._id });
    }
    if (providerPayment.status === "authorized") {
      providerPayment = await razorpay.payments.capture(
        razorpayPaymentId,
        order.amountPaise,
        "INR",
      );
      if (providerPayment.status === "captured") {
        await fulfillOrder(razorpayOrderId, razorpayPaymentId, providerPayment);
        return res.send({ success: true, status: "completed", orderId: order._id });
      }
    }
    if (providerPayment.status === "failed") {
      await recordFailedPayment(providerPayment);
      return res.code(202).send({ success: true, status: "failed", orderId: order._id });
    }
    return res.code(202).send({ success: true, status: "pending", orderId: order._id });
  } catch (error) {
    console.error("Razorpay payment verification failed:", error.message);
    return fail(res, 502, "Unable to confirm payment status yet. Your purchase will update when Razorpay confirms it.");
  }
}

export async function razorpayWebhook(req: ApiRequest, res: ApiReply) {
  const signature = getHeader(req, "x-razorpay-signature");
  const rawBody = req.rawBody;
  if (!process.env.RAZORPAY_WEBHOOK_SECRET) {
    console.warn("Razorpay webhook ignored because RAZORPAY_WEBHOOK_SECRET is not configured.");
    return fail(res, 503, "Razorpay webhook is not configured.");
  }
  if (!Buffer.isBuffer(rawBody)) {
    return fail(res, 503, "Razorpay webhook is not configured.");
  }
  if (!verifyRazorpayWebhookSignature(rawBody, signature)) {
    return fail(res, 400, "Invalid webhook signature.");
  }

  try {
    const event = JSON.parse(rawBody.toString("utf8"));
    const payment = event?.payload?.payment?.entity;
    if (event.event === "payment.captured" && payment) {
      await recordCapturedPayment(payment);
    } else if (event.event === "order.paid") {
      const paidOrder = event?.payload?.order?.entity;
      const orderId = payment?.order_id || paidOrder?.id;
      if (orderId) {
        if (payment?.status === "captured") {
          await fulfillOrder(orderId, payment.id, payment);
        } else {
          await fulfillFromCapturedOrderPayments(orderId);
        }
      }
    } else if (event.event === "payment.authorized" && payment) {
      await captureAuthorizedPayment(payment);
    } else if (event.event === "payment.failed" && payment) {
      await recordFailedPayment(payment);
    }
    return res.code(200).send({ success: true });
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
  if (!order || order.amountPaise !== providerPayment.amount) return;

  const capturedPayment = await getRazorpayClient().payments.capture(
    providerPayment.id,
    order.amountPaise,
    "INR",
  );
  if (capturedPayment.status === "captured") await recordCapturedPayment(capturedPayment);
}

export async function recordCapturedPayment(providerPayment) {
  return fulfillOrder(providerPayment?.order_id, providerPayment?.id, providerPayment);
}

export async function fulfillOrder(razorpayOrderId, razorpayPaymentId, providerPayment = null) {
  if (
    typeof razorpayOrderId !== "string" || typeof razorpayPaymentId !== "string"
  ) return;

  const order = await Order.findOne({ razorpayOrderId })
    .select("+razorpayOrderId +razorpayPaymentId +activeCheckoutKey");
  if (!order || order.status === "completed") return;

  const capturedPayment = providerPayment || await getRazorpayClient().payments.fetch(razorpayPaymentId);
  if (
    capturedPayment?.order_id !== razorpayOrderId ||
    capturedPayment?.id !== razorpayPaymentId ||
    capturedPayment.status !== "captured" ||
    capturedPayment.currency !== "INR" ||
    capturedPayment.amount !== order.amountPaise
  ) return;

  const completedPayment = {
    sellerId: order.sellerId,
    orderId: order._id,
    buyerId: order.buyerId,
    amountPaise: capturedPayment.amount,
    status: "completed",
    paymentMethod: capturedPayment.method || null,
    providerOrderId: capturedPayment.order_id,
    providerReference: capturedPayment.id,
  };
  try {
    await Payment.findOneAndUpdate(
      { providerOrderId: capturedPayment.order_id },
      { $set: completedPayment },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true },
    );
  } catch (error) {
    if (error?.code !== 11000) throw error;
    // Concurrent webhook upserts can race on the unique provider-order index.
    const racedPayment = await Payment.findOne({ providerOrderId: capturedPayment.order_id })
      .select("+providerOrderId +providerReference");
    if (!racedPayment) throw error;
    if (racedPayment.status !== "completed") {
      await Payment.updateOne(
        { _id: racedPayment._id, status: { $ne: "completed" } },
        { $set: completedPayment },
      );
    }
  }
  await Order.updateOne(
    { _id: order._id, status: { $ne: "completed" } },
    {
      $set: { status: "completed", razorpayPaymentId: capturedPayment.id },
      $unset: { activeCheckoutKey: 1 },
    },
  );
}

async function fulfillFromCapturedOrderPayments(razorpayOrderId, razorpayClient = getRazorpayClient()) {
  const payments = await razorpayClient.orders.fetchPayments(razorpayOrderId);
  const capturedPayment = payments?.items?.find((payment) => payment.status === "captured");
  if (capturedPayment?.id) {
    await fulfillOrder(razorpayOrderId, capturedPayment.id, capturedPayment);
  }
}

export async function recordFailedPayment(providerPayment) {
  if (!providerPayment?.order_id || !providerPayment?.id) return;
  const order = await Order.findOne({ razorpayOrderId: providerPayment.order_id })
    .select("+razorpayOrderId");
  if (!order || providerPayment.amount !== order.amountPaise || providerPayment.currency !== "INR") return;

  const existingPayment = await Payment.findOne({ providerOrderId: providerPayment.order_id })
    .select("+providerOrderId +providerReference");
  if (existingPayment?.status === "completed") return;

  const update: any = {
    sellerId: order.sellerId,
    orderId: order._id,
    buyerId: order.buyerId,
    amountPaise: order.amountPaise,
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

export async function getCatalog(_req: ApiRequest, res: ApiReply) {
  try {
    const cachedCatalog = await getCachedJson(PUBLISHED_CATALOG_CACHE_KEY);
    if (cachedCatalog) return res.send(cachedCatalog);

    const notes = await Note.find({
      status: "published",
      cloudinaryPublicId: { $ne: null },
    })
      .select("title subject description pricePaise discountPercent fileSize demoPageCount coverImageUrl createdAt sellerId +demoCloudinaryPublicId")
      .populate("sellerId", "username displayName")
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    const catalog = {
      success: true,
      notes: notes.map(({ demoCloudinaryPublicId, ...note }) => ({
        ...note,
        demoPageCount: demoCloudinaryPublicId ? note.demoPageCount : 0,
      })),
    };
    await setCachedJson(
      PUBLISHED_CATALOG_CACHE_KEY,
      catalog,
      PUBLISHED_CATALOG_CACHE_TTL_SECONDS,
    );
    return res.send(catalog);
  } catch (error) {
    console.error("Buyer catalog request failed:", error.message);
    return fail(res, 500, "Unable to load available notes.");
  }
}

export async function getBuyerOrders(req: ApiRequest, res: ApiReply) {
  try {
    const requestedStatus = req.query.status === undefined ? "all" : req.query.status;
    const allowedStatuses = ["all", "pending", "completed", "cancelled"];
    if (!allowedStatuses.includes(requestedStatus)) {
      return fail(res, 400, "Invalid order status filter.");
    }
    await reconcilePendingOrders(req.userId);

    const requestedPage = Number.parseInt(req.query.page, 10) || 1;
    const page = Number.isSafeInteger(requestedPage) ? Math.max(1, Math.min(requestedPage, 1000000)) : 1;
    const orderFilter: any = {
      buyerId: req.userId,
      ...(requestedStatus === "all" ? {} : { status: requestedStatus }),
    };
    const pageSize = 100;
    const [orders, summary, totalCount, completedNoteIds] = await Promise.all([
      Order.find(orderFilter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * pageSize)
        .limit(pageSize)
        .populate("noteId", "title subject coverImageUrl")
        .populate("sellerId", "username displayName")
        .lean(),
      Order.aggregate([
        { $match: { buyerId: new mongoose.Types.ObjectId(req.userId) } },
        {
          $group: {
            _id: null,
            completedCount: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } },
            totalPaidPaise: {
              $sum: { $cond: [{ $eq: ["$status", "completed"] }, "$amountPaise", 0] },
            },
            orderCount: { $sum: 1 },
          },
        },
      ]),
      Order.countDocuments(orderFilter),
      Order.distinct("noteId", { buyerId: req.userId, status: "completed" }),
    ]);
    return res.send({
      success: true,
      orders,
      purchasedNoteIds: completedNoteIds.map((noteId) => noteId.toString()),
      summary: summary[0] ?? { completedCount: 0, totalPaidPaise: 0, orderCount: 0 },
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

export async function reconcilePendingOrders(buyerId, razorpayClient = getRazorpayClient()) {
  if (!hasRazorpayConfig() || !razorpayClient) return;

  const recentPendingOrders = await Order.find({
    buyerId,
    status: "pending",
    createdAt: { $gte: new Date(Date.now() - 48 * 60 * 60 * 1000) },
    razorpayOrderId: { $type: "string" },
  })
    .select("+razorpayOrderId")
    .lean();

  for (const order of recentPendingOrders) {
    try {
      const payments = await razorpayClient.orders.fetchPayments(order.razorpayOrderId);
      const capturedPayment = payments?.items?.find((payment) => payment.status === "captured");
      if (capturedPayment?.id) {
        await fulfillOrder(order.razorpayOrderId, capturedPayment.id, capturedPayment);
      }
    } catch (error) {
      console.warn(
        `Razorpay order reconciliation failed for ${order.razorpayOrderId}:`,
        error.message,
      );
    }
  }
}

export async function downloadPurchasedNote(req: ApiRequest, res: ApiReply) {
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

    const note = await Note.findOne({ _id: req.params.noteId, status: { $in: ["published", "archived"] } })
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
    res.header("Cache-Control", "private, no-store");
    return res.redirect(downloadUrl, 302);
  } catch (error) {
    console.error("Buyer note download failed:", error.message);
    return fail(res, 500, "Unable to download the note.");
  }
}

export async function updateBuyerProfile(req: ApiRequest, res: ApiReply) {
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
    return res.send({ success: true, user: publicProfile(user) });
  } catch (error) {
    if (error?.code === 11000) return fail(res, 409, "That username is already in use.");
    console.error("Buyer profile update failed:", error.message);
    return fail(res, 500, "Unable to save profile changes.");
  }
}

export async function createBuyerSupportTicket(req: ApiRequest, res: ApiReply) {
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

    return res.code(201).send({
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
