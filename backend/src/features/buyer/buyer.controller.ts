import crypto from "node:crypto";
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
  acquireValkeyLock,
  claimOnceKey,
  deleteCacheKey,
  getCachedString,
  PUBLISHED_CATALOG_CACHE_KEY,
  PUBLISHED_CATALOG_CACHE_TTL_SECONDS,
  releaseValkeyLock,
  setCachedString,
} from "../../config/valkey.js";
import { sendSupportMail } from "../../config/mailer.js";
import {
  getRazorpayClient,
  hasRazorpayConfig,
  verifyRazorpayCheckoutSignature,
  verifyRazorpayWebhookSignature,
} from "../../config/razorpay.js";
import { invalidateUserAuthCache } from "../../middleware/auth.middleware.js";
import {
  cacheBuyerNoteEntitlement,
  invalidateBuyerNoteEntitlement,
} from "./notes-download.controller.js";

const fail = (res: ApiReply, status: number, message: string) => res.code(status).send({ success: false, message });
const razorpayKeyId = () => process.env.RAZORPAY_KEY_ID;
const STALE_CHECKOUT_TTL_MS = 30 * 60 * 1000;
const STUCK_UNREADY_CHECKOUT_TTL_MS = 2 * 60 * 1000;
const CHECKOUT_LOCK_RETRIES = 12;
const CHECKOUT_LOCK_RETRY_DELAY_MS = 150;
const CATALOG_L1_TTL_MS = 15_000;

let catalogL1Cache: { json: string; etag: string; expiresAt: number } | null = null;

async function acquireCheckoutLock(key: string): Promise<string | null> {
  for (let attempt = 0; attempt < CHECKOUT_LOCK_RETRIES; attempt += 1) {
    const token = await acquireValkeyLock(key, 10_000);
    if (token) return token;
    if (attempt < CHECKOUT_LOCK_RETRIES - 1) {
      await new Promise((resolve) => setTimeout(resolve, CHECKOUT_LOCK_RETRY_DELAY_MS));
    }
  }
  return null;
}

export async function invalidateCatalogCache(): Promise<void> {
  catalogL1Cache = null;
  await deleteCacheKey(PUBLISHED_CATALOG_CACHE_KEY);
}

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

  const checkoutLockKey = `lock:checkout:${req.userId}:${noteId}`;
  let lockToken: string | null = null;
  let recoveryNote: { title: string; pricePaise: number; discountPercent?: number | null } | null = null;
  let recoveryAmountPaise: number | null = null;
  let recoveryPromoCode = "";

  try {
    const note = await Note.findOne({ _id: noteId, status: "published" })
      .select("title pricePaise promoCode discountPercent sellerId +cloudinaryPublicId")
      .lean();
    if (!note?.cloudinaryPublicId) return fail(res, 404, "Published note not found.");
    recoveryNote = note;
    if (note.sellerId?.toString() === req.userId) {
      return fail(res, 403, "You cannot purchase your own note.");
    }

    const submittedPromoCode = typeof req.body?.promoCode === "string"
      ? req.body.promoCode.trim().toUpperCase()
      : "";
    recoveryPromoCode = submittedPromoCode;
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
    recoveryAmountPaise = amountPaise;

    if (amountPaise > 0 && amountPaise < 100) {
      return fail(res, 400, "Payable checkout total must be at least ₹1.00 or free.");
    }
    if (amountPaise > 0 && !hasRazorpayConfig()) {
      return fail(res, 503, "Razorpay checkout is not configured on the server.");
    }

    lockToken = await acquireCheckoutLock(checkoutLockKey);
    if (!lockToken) {
      return fail(res, 409, "Another checkout request is still processing. Please retry in a few seconds.");
    }

    const activeCheckoutKey = `${req.userId}:${noteId}`;
    const relatedOrders = await Order.find({
      buyerId: req.userId,
      $or: [
        { idempotencyKey },
        { noteId, status: "completed" },
        { activeCheckoutKey },
      ],
    })
      .select("+razorpayOrderId +activeCheckoutKey +checkoutReady +idempotencyKey createdAt")
      .lean();

    const priorRequest = relatedOrders.find((item) => item.idempotencyKey === idempotencyKey);
    if (priorRequest) {
      if (priorRequest.noteId?.toString() !== noteId) {
        return fail(res, 409, "This checkout request key has already been used.");
      }
      if (priorRequest.status === "completed") {
        void cacheBuyerNoteEntitlement(req.userId, noteId);
        return res.send({ success: true, purchased: true, orderId: priorRequest._id });
      }
      if (priorRequest.status === "cancelled") {
        return fail(res, 409, "This checkout session expired. Please start a new checkout.");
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

    const completedPurchase = relatedOrders.find(
      (item) => item.status === "completed" && (
        item.noteId?.toString() === noteId || item.activeCheckoutKey === activeCheckoutKey
      ),
    );
    if (completedPurchase) {
      if (completedPurchase.activeCheckoutKey === activeCheckoutKey) {
        void Order.updateOne(
          { _id: completedPurchase._id, status: "completed", activeCheckoutKey },
          { $unset: { activeCheckoutKey: 1 } },
        ).catch((error) => console.error("Failed to release completed checkout key:", error.message));
      }
      void cacheBuyerNoteEntitlement(req.userId, noteId);
      return res.send({ success: true, purchased: true, orderId: completedPurchase._id });
    }

    const cancelledCheckoutWithKey = relatedOrders.find(
      (item) => item.activeCheckoutKey === activeCheckoutKey && item.status === "cancelled",
    );
    if (cancelledCheckoutWithKey) {
      await Order.updateOne(
        {
          _id: cancelledCheckoutWithKey._id,
          status: "cancelled",
          activeCheckoutKey,
        },
        { $unset: { activeCheckoutKey: 1 } },
      );
    }

    const existingCheckout = relatedOrders.find(
      (item) => item.activeCheckoutKey === activeCheckoutKey && item.status === "pending",
    );
    if (existingCheckout) {
      const amountOrPromoChanged =
        existingCheckout.amountPaise !== amountPaise ||
        (existingCheckout.promoCode || null) !== (submittedPromoCode || null);
      const ageMs = existingCheckout.createdAt
        ? Date.now() - new Date(existingCheckout.createdAt).getTime()
        : 0;
      const isStale =
        ageMs > STALE_CHECKOUT_TTL_MS ||
        (!existingCheckout.checkoutReady && ageMs > STUCK_UNREADY_CHECKOUT_TTL_MS);

      if (!amountOrPromoChanged && !isStale) {
        if (existingCheckout.razorpayOrderId && existingCheckout.checkoutReady) {
          return res.send(checkoutPayload(existingCheckout, note));
        }
        return fail(res, 409, "Your checkout is being prepared. Please retry shortly.");
      }

      // Verify with Razorpay before replacing a pending order so an already-paid order is never cancelled.
      if (existingCheckout.razorpayOrderId && hasRazorpayConfig()) {
        const razorpayClient = getRazorpayClient();
        try {
          const payments = await razorpayClient.orders.fetchPayments(existingCheckout.razorpayOrderId);
          const capturedPayment = payments?.items?.find((payment) => payment.status === "captured");
          if (capturedPayment?.id) {
            await fulfillOrder(existingCheckout.razorpayOrderId, capturedPayment.id, capturedPayment);
            return res.send({ success: true, purchased: true, orderId: existingCheckout._id });
          }
          const authorizedPayment = payments?.items?.find(
            (payment) =>
              payment.status === "authorized" &&
              payment.amount === existingCheckout.amountPaise &&
              payment.currency === "INR",
          );
          if (authorizedPayment?.id) {
            const captured = await razorpayClient.payments.capture(
              authorizedPayment.id,
              existingCheckout.amountPaise,
              "INR",
            );
            if (captured.status === "captured") {
              await fulfillOrder(existingCheckout.razorpayOrderId, captured.id, captured);
              return res.send({ success: true, purchased: true, orderId: existingCheckout._id });
            }
          }
        } catch (providerCheckError) {
          console.warn(
            `Unable to verify stale checkout ${existingCheckout.razorpayOrderId}:`,
            providerCheckError.message,
          );
          return fail(res, 409, "An earlier checkout is still active for this note. Please retry in a moment.");
        }
      }

      await Promise.all([
        Order.updateOne(
          { _id: existingCheckout._id, status: "pending" },
          { $set: { status: "cancelled" }, $unset: { activeCheckoutKey: 1 } },
        ),
        Payment.updateOne(
          { orderId: existingCheckout._id, status: "pending" },
          { $set: { status: "failed" } },
        ),
      ]);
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
      void cacheBuyerNoteEntitlement(req.userId, noteId);
      return res.send({ success: true, purchased: true, orderId: order._id });
    }

    try {
      const razorpayOrder = await getRazorpayClient().orders.create({
        amount: amountPaise,
        currency: "INR",
        receipt: order._id.toString(),
        notes: {
          orderId: order._id.toString(),
          noteId: note._id.toString(),
          buyerId: String(req.userId),
        },
      });
      await Promise.all([
        Order.updateOne(
          { _id: order._id },
          { $set: { razorpayOrderId: razorpayOrder.id, checkoutReady: true } },
        ),
        Payment.create({
          sellerId: note.sellerId,
          orderId: order._id,
          buyerId: req.userId,
          amountPaise,
          status: "pending",
          providerOrderId: razorpayOrder.id,
        }),
      ]);
      order.razorpayOrderId = razorpayOrder.id;
      order.checkoutReady = true;
      return res.code(201).send(checkoutPayload(order, note));
    } catch (error) {
      console.error("Razorpay order creation failed:", error.message);
      await Promise.all([
        Payment.deleteOne({ orderId: order._id }).catch(() => {}),
        Order.deleteOne({ _id: order._id, buyerId: req.userId }).catch(() => {}),
      ]);
      return fail(res, 502, "Unable to start checkout. Please try again.");
    }
  } catch (error) {
    if (error?.code === 11000) {
      const conflictingOrder = await Order.findOne({ activeCheckoutKey: `${req.userId}:${noteId}` })
        .select("+razorpayOrderId +activeCheckoutKey +checkoutReady +idempotencyKey")
        .lean()
        .catch(() => null);

      if (conflictingOrder?.status === "completed") {
        void Order.updateOne(
          { _id: conflictingOrder._id, status: "completed", activeCheckoutKey: `${req.userId}:${noteId}` },
          { $unset: { activeCheckoutKey: 1 } },
        ).catch((updateError) => console.error("Failed to release completed checkout key:", updateError.message));
        void cacheBuyerNoteEntitlement(req.userId, noteId);
        return res.send({ success: true, purchased: true, orderId: conflictingOrder._id });
      }
      if (conflictingOrder?.status === "cancelled") {
        await Order.updateOne(
          { _id: conflictingOrder._id, status: "cancelled", activeCheckoutKey: `${req.userId}:${noteId}` },
          { $unset: { activeCheckoutKey: 1 } },
        );
      }
      if (
        conflictingOrder?.status === "pending" &&
        conflictingOrder.razorpayOrderId &&
        conflictingOrder.checkoutReady &&
        recoveryAmountPaise !== null &&
        conflictingOrder.amountPaise === recoveryAmountPaise &&
        (conflictingOrder.promoCode || null) === (recoveryPromoCode || null) &&
        recoveryNote
      ) {
        return res.send(checkoutPayload(conflictingOrder, recoveryNote));
      }
      console.warn("Checkout duplicate-key conflict:", error.keyPattern || error.message);
      return fail(res, 409, "Checkout is recovering an earlier order. Please retry in a few seconds.");
    }
    console.error("Buyer checkout request failed:", error.message);
    return fail(res, 500, "Unable to start checkout.");
  } finally {
    await releaseValkeyLock(checkoutLockKey, lockToken);
  }
}

export async function verifyNoteCheckout(req: ApiRequest, res: ApiReply) {
  const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = req.body || {};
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
      if (order.noteId) void cacheBuyerNoteEntitlement(req.userId, String(order.noteId));
      return res.send({ success: true, status: "completed", orderId: order._id });
    }
    if (order.status === "cancelled") {
      return fail(res, 409, "This checkout order is no longer active. Please start a new checkout.");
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
      await fulfillOrder(razorpayOrderId, razorpayPaymentId, providerPayment, order);
      return res.send({ success: true, status: "completed", orderId: order._id });
    }
    if (providerPayment.status === "authorized") {
      try {
        providerPayment = await razorpay.payments.capture(
          razorpayPaymentId,
          order.amountPaise,
          "INR",
        );
      } catch (captureError) {
        // Concurrent webhook capture can race with client verification; re-check before failing.
        const latestPayment = await razorpay.payments.fetch(razorpayPaymentId).catch(() => null);
        if (latestPayment?.status === "captured") {
          providerPayment = latestPayment;
        } else {
          throw captureError;
        }
      }
      if (providerPayment.status === "captured") {
        await fulfillOrder(razorpayOrderId, razorpayPaymentId, providerPayment, order);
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

  const eventId = getHeader(req, "x-razorpay-event-id")?.trim();
  const dedupKey = eventId && /^[A-Za-z0-9._:-]{6,120}$/.test(eventId)
    ? `webhook:rzp:${eventId}`
    : null;
  if (dedupKey) {
    const claimed = await claimOnceKey(dedupKey, 24 * 60 * 60);
    if (!claimed) {
      return res.code(200).send({ success: true, deduplicated: true });
    }
  }

  try {
    const event = JSON.parse(rawBody.toString("utf8"));
    const payment = event?.payload?.payment?.entity;
    const refund = event?.payload?.refund?.entity;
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
    } else if ((event.event === "payment.refunded" || event.event === "refund.processed") && (payment || refund)) {
      await recordRefundedPayment(payment, refund);
    }
    return res.code(200).send({ success: true });
  } catch (error) {
    if (dedupKey) {
      await deleteCacheKey(dedupKey);
    }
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
  if (!order || order.status !== "pending" || order.amountPaise !== providerPayment.amount) return;

  const razorpay = getRazorpayClient();
  let capturedPayment;
  try {
    capturedPayment = await razorpay.payments.capture(
      providerPayment.id,
      order.amountPaise,
      "INR",
    );
  } catch (captureError) {
    const latestPayment = await razorpay.payments.fetch(providerPayment.id).catch(() => null);
    if (latestPayment?.status === "captured") {
      capturedPayment = latestPayment;
    } else {
      throw captureError;
    }
  }
  if (capturedPayment.status === "captured") {
    await fulfillOrder(order.razorpayOrderId, capturedPayment.id, capturedPayment, order);
  }
}

export async function recordCapturedPayment(providerPayment) {
  return fulfillOrder(providerPayment?.order_id, providerPayment?.id, providerPayment);
}

export async function fulfillOrder(razorpayOrderId, razorpayPaymentId, providerPayment = null, preloadedOrder = null) {
  if (
    typeof razorpayOrderId !== "string" || typeof razorpayPaymentId !== "string"
  ) return;

  const order = preloadedOrder || await Order.findOne({ razorpayOrderId })
    .select("+razorpayOrderId +razorpayPaymentId +activeCheckoutKey");
  if (!order || order.status !== "pending") return;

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
  if (order.buyerId && order.noteId) {
    void cacheBuyerNoteEntitlement(String(order.buyerId), String(order.noteId));
  }
}

async function recordRefundedPayment(providerPayment, refundEntity = null) {
  const razorpayOrderId = providerPayment?.order_id;
  const razorpayPaymentId = providerPayment?.id || refundEntity?.payment_id;
  if (!razorpayOrderId && !razorpayPaymentId) return;

  const order = await Order.findOne(
    razorpayOrderId ? { razorpayOrderId } : { razorpayPaymentId },
  ).select("+razorpayOrderId +razorpayPaymentId");
  if (!order) return;

  const refundedAmount = Number(
    providerPayment?.amount_refunded ?? refundEntity?.amount ?? 0,
  );
  const isFullRefund =
    providerPayment?.status === "refunded" ||
    (order.amountPaise > 0 && refundedAmount >= order.amountPaise);
  if (!isFullRefund) return;

  await Promise.all([
    Payment.updateOne(
      { orderId: order._id },
      { $set: { status: "refunded" } },
    ),
    Order.updateOne(
      { _id: order._id },
      { $set: { status: "cancelled" }, $unset: { activeCheckoutKey: 1 } },
    ),
  ]);

  if (order.buyerId && order.noteId) {
    await invalidateBuyerNoteEntitlement(String(order.buyerId), String(order.noteId));
  }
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

export async function getCatalog(req: ApiRequest, res: ApiReply) {
  try {
    const useL1 = process.env.NODE_ENV !== "test";
    const clientEtag = getHeader(req, "if-none-match");

    if (useL1 && catalogL1Cache && catalogL1Cache.expiresAt > Date.now()) {
      if (clientEtag === catalogL1Cache.etag) {
        res.headers({ ETag: catalogL1Cache.etag, "Cache-Control": "private, max-age=30, must-revalidate" });
        return res.code(304).send();
      }
      res.headers({
        "Content-Type": "application/json; charset=utf-8",
        ETag: catalogL1Cache.etag,
        "Cache-Control": "private, max-age=30, must-revalidate",
      });
      return res.send(catalogL1Cache.json);
    }

    const cachedCatalogJson = await getCachedString(PUBLISHED_CATALOG_CACHE_KEY);
    if (cachedCatalogJson) {
      const etag = `"${crypto.createHash("sha1").update(cachedCatalogJson).digest("hex")}"`;
      if (useL1) {
        catalogL1Cache = { json: cachedCatalogJson, etag, expiresAt: Date.now() + CATALOG_L1_TTL_MS };
      }
      if (clientEtag === etag) {
        res.headers({ ETag: etag, "Cache-Control": "private, max-age=30, must-revalidate" });
        return res.code(304).send();
      }
      res.headers({
        "Content-Type": "application/json; charset=utf-8",
        ETag: etag,
        "Cache-Control": "private, max-age=30, must-revalidate",
      });
      return res.send(cachedCatalogJson);
    }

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
    const serialized = JSON.stringify(catalog);
    const etag = `"${crypto.createHash("sha1").update(serialized).digest("hex")}"`;
    if (useL1) {
      catalogL1Cache = { json: serialized, etag, expiresAt: Date.now() + CATALOG_L1_TTL_MS };
    }
    void setCachedString(
      PUBLISHED_CATALOG_CACHE_KEY,
      serialized,
      PUBLISHED_CATALOG_CACHE_TTL_SECONDS,
    );

    if (clientEtag === etag) {
      res.headers({ ETag: etag, "Cache-Control": "private, max-age=30, must-revalidate" });
      return res.code(304).send();
    }
    res.headers({
      "Content-Type": "application/json; charset=utf-8",
      ETag: etag,
      "Cache-Control": "private, max-age=30, must-revalidate",
    });
    return res.send(serialized);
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
    const [orders, summaryRows, filteredCount] = await Promise.all([
      Order.find(orderFilter)
        .select("sellerId noteId amountPaise originalAmountPaise promoCode status createdAt updatedAt")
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
            completedNoteIds: {
              $addToSet: {
                $cond: [{ $eq: ["$status", "completed"] }, "$noteId", "$$REMOVE"],
              },
            },
          },
        },
      ]),
      requestedStatus === "all" ? Promise.resolve(null) : Order.countDocuments(orderFilter),
    ]);

    const agg = summaryRows[0];
    const totalCount = filteredCount ?? agg?.orderCount ?? 0;
    const summary = agg
      ? {
        completedCount: agg.completedCount,
        totalPaidPaise: agg.totalPaidPaise,
        orderCount: agg.orderCount,
      }
      : { completedCount: 0, totalPaidPaise: 0, orderCount: 0 };

    return res.send({
      success: true,
      orders,
      purchasedNoteIds: (agg?.completedNoteIds ?? []).map((noteId) => noteId.toString()),
      summary,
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
    .select("+razorpayOrderId createdAt")
    .lean();

  if (!recentPendingOrders || recentPendingOrders.length === 0) return;

  const candidates = recentPendingOrders
    .slice()
    .sort((left, right) => {
      const leftTime = left.createdAt ? new Date(left.createdAt).getTime() : 0;
      const rightTime = right.createdAt ? new Date(right.createdAt).getTime() : 0;
      return rightTime - leftTime;
    })
    .slice(0, 10);

  const batchSize = 4;
  for (let i = 0; i < candidates.length; i += batchSize) {
    const batch = candidates.slice(i, i + batchSize);
    await Promise.allSettled(
      batch.map(async (order) => {
        try {
          const ageMs = order.createdAt
            ? Date.now() - new Date(order.createdAt).getTime()
            : 0;
          const cooldownSeconds = ageMs > 15 * 60 * 1000 ? 120 : 10;
          const allowed = await claimOnceKey(`reconcile:cd:${order.razorpayOrderId}`, cooldownSeconds);
          if (!allowed) return;

          const payments = await razorpayClient.orders.fetchPayments(order.razorpayOrderId);
          const capturedPayment = payments?.items?.find((payment) => payment.status === "captured");
          if (capturedPayment?.id) {
            await fulfillOrder(order.razorpayOrderId, capturedPayment.id, capturedPayment);
            return;
          }

          const authorizedPayment = payments?.items?.find(
            (payment) => payment.status === "authorized" && payment.currency === "INR",
          );
          if (authorizedPayment?.id && typeof razorpayClient.payments?.capture === "function") {
            const fullOrder = await Order.findOne({ razorpayOrderId: order.razorpayOrderId })
              .select("+razorpayOrderId +razorpayPaymentId +activeCheckoutKey");
            if (fullOrder && fullOrder.status === "pending" && fullOrder.amountPaise === authorizedPayment.amount) {
              const captured = await razorpayClient.payments.capture(
                authorizedPayment.id,
                fullOrder.amountPaise,
                "INR",
              );
              if (captured?.status === "captured") {
                await fulfillOrder(order.razorpayOrderId, captured.id, captured, fullOrder);
              }
            }
          }
        } catch (error) {
          console.warn(
            `Razorpay order reconciliation failed for ${order.razorpayOrderId}:`,
            error.message,
          );
        }
      }),
    );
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
    let authorized = (await getCachedString(`entitlement:${req.userId}:${req.params.noteId}`)) === "1";
    if (!authorized) {
      const purchase = await Order.exists({
        buyerId: req.userId,
        noteId: req.params.noteId,
        status: "completed",
      });
      if (!purchase) return fail(res, 403, "A completed purchase is required to download this note.");
      void cacheBuyerNoteEntitlement(req.userId, req.params.noteId);
    }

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
    void invalidateUserAuthCache(req.userId);
    void invalidateCatalogCache();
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
