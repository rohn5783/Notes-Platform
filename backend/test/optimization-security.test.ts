import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { after, before, test } from "node:test";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import Razorpay from "razorpay";
import { PDFDocument } from "pdf-lib";

process.env.JWT_SECRET = "test-only-secret-that-is-long-enough-for-hmac";
process.env.NODE_ENV = "test";
process.env.CLIENT_ORIGIN = "http://localhost:5173";
process.env.TRUST_PROXY_HOPS = "0";
process.env.RAZORPAY_WEBHOOK_SECRET = "test-webhook-secret";
process.env.RAZORPAY_KEY_ID = "rzp_test_example";
process.env.RAZORPAY_KEY_SECRET = "test-payment-secret";
process.env.CLOUDINARY_CLOUD_NAME = "test-cloud";
process.env.CLOUDINARY_API_KEY = "test-key";
process.env.CLOUDINARY_API_SECRET = "test-secret";

const { hashPassword, verifyPassword, default: User } = await import(
  "../src/features/auth/user.model.js"
);
const { verifyRazorpayCheckoutSignature } = await import("../src/config/razorpay.js");
const { fulfillOrder } = await import("../src/features/buyer/buyer.controller.js");
const {
  fetchOriginalPdfBuffer,
  invalidateNoteRawPdfCache,
  warmRawPdfCache,
} = await import("../src/features/buyer/services/pdf-storage.service.js");
const { default: app } = await import("../src/app.js");
const { default: Note } = await import("../src/features/notes/note.model.js");
const { default: Order } = await import("../src/features/orders/order.model.js");
const { default: Payment } = await import("../src/features/orders/payment.model.js");

const buyerUser = {
  _id: "64c000000000000000000101",
  username: "opt_buyer",
  displayName: "Optimized Buyer",
  email: "optbuyer@example.com",
  role: "buyer",
  emailVerified: true,
  tokenVersion: 0,
};

let baseUrl = "";
const originalFindById = User.findById;

before(async () => {
  User.findById = (id) => {
    const record = String(id) === buyerUser._id ? buyerUser : null;
    return {
      select: async () => record,
      then: (resolve, reject) => Promise.resolve(record).then(resolve, reject),
    };
  };
  baseUrl = await app.listen({ port: 0, host: "127.0.0.1" });
});

after(async () => {
  User.findById = originalFindById;
  await app.close();
});

function tokenFor(userId = buyerUser._id) {
  return jwt.sign({ userId, tokenVersion: 0 }, process.env.JWT_SECRET!, {
    expiresIn: "5m",
  });
}

test("scrypt password hashing verifies cleanly and signals rehash for legacy bcrypt hashes", async () => {
  const scryptHash = await hashPassword("my-strong-pass-123");
  assert.match(scryptHash, /^\$scrypt\$16384\$8\$1\$/);

  const validScrypt = await verifyPassword("my-strong-pass-123", scryptHash);
  assert.deepEqual(validScrypt, { valid: true, needsRehash: false });

  const wrongScrypt = await verifyPassword("wrong-pass-123", scryptHash);
  assert.deepEqual(wrongScrypt, { valid: false, needsRehash: false });

  const malformedScrypt = await verifyPassword("x", "$scrypt$bad$format");
  assert.deepEqual(malformedScrypt, { valid: false, needsRehash: false });

  const legacyBcrypt = await bcrypt.hash("legacy-pass-123", 4);
  const validLegacy = await verifyPassword("legacy-pass-123", legacyBcrypt);
  assert.deepEqual(validLegacy, { valid: true, needsRehash: true });

  const wrongLegacy = await verifyPassword("wrong-legacy", legacyBcrypt);
  assert.deepEqual(wrongLegacy, { valid: false, needsRehash: false });
});

test("GET /api/auth/me reuses user loaded by auth middleware without duplicate DB query", async () => {
  const savedFindById = User.findById;
  let dbCalls = 0;
  User.findById = (id) => {
    dbCalls += 1;
    const record = String(id) === buyerUser._id ? buyerUser : null;
    return {
      select: async () => record,
    };
  };

  try {
    const res = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Cookie: `token=${tokenFor()}` },
    });
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.user.username, buyerUser.username);
    assert.equal(dbCalls, 1);
  } finally {
    User.findById = savedFindById;
  }
});

test("raw PDF cache deduplicates concurrent Cloudinary fetches, supports warm-up, and invalidates", async () => {
  const doc = await PDFDocument.create();
  doc.addPage([300, 400]);
  const samplePdfBytes = Buffer.from(await doc.save());

  const originalFetch = globalThis.fetch;
  let remoteFetchCount = 0;
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.includes("cloudinary.com")) {
      remoteFetchCount += 1;
      await new Promise((resolve) => setTimeout(resolve, 25));
      return new Response(samplePdfBytes, { status: 200 });
    }
    return originalFetch(input, init);
  };

  const noteId = "64c000000000000000000999";
  const note = {
    _id: noteId,
    title: "Cached Note",
    cloudinaryPublicId: "notes/seller/cached-v1.pdf",
  };

  try {
    await invalidateNoteRawPdfCache(noteId);

    // 5 concurrent callers share a single remote fetch
    const results = await Promise.all(
      Array.from({ length: 5 }, () => fetchOriginalPdfBuffer(note)),
    );
    assert.equal(remoteFetchCount, 1);
    for (const buf of results) {
      assert.equal(buf.equals(samplePdfBytes), true);
    }

    // Subsequent call uses L1 cache
    await fetchOriginalPdfBuffer(note);
    assert.equal(remoteFetchCount, 1);

    // Invalidation forces next fetch from remote
    await invalidateNoteRawPdfCache(noteId);
    await fetchOriginalPdfBuffer(note);
    assert.equal(remoteFetchCount, 2);

    // Seller warm-up avoids remote fetch completely for new version
    const warmedNote = {
      _id: noteId,
      title: "Cached Note",
      cloudinaryPublicId: "notes/seller/warmed-v2.pdf",
    };
    await warmRawPdfCache("note", noteId, warmedNote.cloudinaryPublicId, samplePdfBytes);
    const warmedResult = await fetchOriginalPdfBuffer(warmedNote);
    assert.equal(warmedResult.equals(samplePdfBytes), true);
    assert.equal(remoteFetchCount, 2);
  } finally {
    await invalidateNoteRawPdfCache(noteId);
    globalThis.fetch = originalFetch;
  }
});

test("demo preview supports ETag conditional caching with 304 Not Modified", async () => {
  const savedNoteFindOne = Note.findOne;
  const noteId = "64c000000000000000000888";
  Note.findOne = () => ({
    select: () => ({
      lean: async () => ({
        _id: noteId,
        title: "Demo Caching Note",
        subject: "CS",
        demoPageCount: 2,
        updatedAt: new Date("2026-01-01T00:00:00.000Z"),
      }),
    }),
  });

  try {
    const first = await fetch(`${baseUrl}/api/buyer/notes/${noteId}/demo-preview`, {
      headers: { Cookie: `token=${tokenFor()}` },
    });
    assert.equal(first.status, 200);
    assert.equal(first.headers.get("content-type"), "application/pdf");
    const etag = first.headers.get("etag");
    assert.ok(etag);
    assert.match(first.headers.get("cache-control") ?? "", /private, no-cache/);
    const firstBytes = await first.arrayBuffer();
    assert.ok(firstBytes.byteLength > 0);

    const second = await fetch(`${baseUrl}/api/buyer/notes/${noteId}/demo-preview`, {
      headers: {
        Cookie: `token=${tokenFor()}`,
        "If-None-Match": etag,
      },
    });
    assert.equal(second.status, 304);
    assert.equal(second.headers.get("etag"), etag);
  } finally {
    Note.findOne = savedNoteFindOne;
  }
});

test("verifyRazorpayCheckoutSignature strictly rejects malformed or non-hex inputs", () => {
  assert.equal(verifyRazorpayCheckoutSignature("", "pay_123", "a".repeat(64)), false);
  assert.equal(verifyRazorpayCheckoutSignature("order_123", "", "a".repeat(64)), false);
  assert.equal(verifyRazorpayCheckoutSignature("order_123", "pay_123", "zzzz".repeat(16)), false);
  assert.equal(verifyRazorpayCheckoutSignature("order_123", "pay_123", "abc"), false);
});

test("checkout rejects sub-rupee non-zero payable amounts before hitting Razorpay", async () => {
  const savedFindOne = Note.findOne;
  Note.findOne = () => ({
    select: () => ({
      lean: async () => ({
        _id: "64c000000000000000000777",
        sellerId: "64c000000000000000000002",
        title: "Cheap Note",
        pricePaise: 50,
        cloudinaryPublicId: "notes/cheap.pdf",
      }),
    }),
  });

  try {
    const res = await fetch(`${baseUrl}/api/buyer/notes/64c000000000000000000777/checkout`, {
      method: "POST",
      headers: {
        Cookie: `token=${tokenFor()}`,
        "Idempotency-Key": "11111111-2222-4333-8444-555555555555",
        "Content-Type": "application/json",
      },
      body: "{}",
    });
    assert.equal(res.status, 400);
    assert.match((await res.json()).message, /₹1\.00/);
  } finally {
    Note.findOne = savedFindOne;
  }
});

test("cancelled orders cannot be fulfilled via verifyNoteCheckout or fulfillOrder", async () => {
  const savedOrderFindOne = Order.findOne;
  const savedPaymentUpsert = Payment.findOneAndUpdate;
  const cancelledOrder = {
    _id: "local-cancelled-order",
    noteId: "note-1",
    sellerId: "seller-1",
    buyerId: buyerUser._id,
    razorpayOrderId: "order_Cancelled1",
    amountPaise: 2500,
    status: "cancelled",
  };
  Order.findOne = () => ({
    select: () => ({
      lean: async () => cancelledOrder,
      then: (resolve, reject) => Promise.resolve(cancelledOrder).then(resolve, reject),
    }),
  });
  Payment.findOneAndUpdate = async () => {
    assert.fail("cancelled orders must never record completed payments");
  };

  try {
    await fulfillOrder("order_Cancelled1", "pay_Cancelled1", {
      id: "pay_Cancelled1",
      order_id: "order_Cancelled1",
      amount: 2500,
      currency: "INR",
      status: "captured",
    });

    const sig = createHmac("sha256", process.env.RAZORPAY_KEY_SECRET!)
      .update("order_Cancelled1|pay_Cancelled1")
      .digest("hex");
    const res = await fetch(`${baseUrl}/api/buyer/checkout/verify`, {
      method: "POST",
      headers: {
        Cookie: `token=${tokenFor()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        razorpayOrderId: "order_Cancelled1",
        razorpayPaymentId: "pay_Cancelled1",
        razorpaySignature: sig,
      }),
    });
    assert.equal(res.status, 409);
  } finally {
    Order.findOne = savedOrderFindOne;
    Payment.findOneAndUpdate = savedPaymentUpsert;
  }
});

test("verifyNoteCheckout handles authorized payment capture race when webhook captured concurrently", async () => {
  const savedOrderFindOne = Order.findOne;
  const savedOrderUpdateOne = Order.updateOne;
  const savedPaymentUpsert = Payment.findOneAndUpdate;
  const savedAddResources = Razorpay.prototype.addResources;

  const order = {
    _id: "local-race-order",
    noteId: "64c000000000000000000555",
    sellerId: "seller-1",
    buyerId: buyerUser._id,
    razorpayOrderId: "order_CaptureRace1",
    amountPaise: 5000,
    status: "pending",
  };
  let fetchCalls = 0;

  Order.findOne = () => ({
    select: () => ({
      lean: async () => order,
    }),
  });
  Order.updateOne = async (_filter, update) => {
    order.status = update.$set.status;
    return { modifiedCount: 1 };
  };
  Payment.findOneAndUpdate = async (_filter, update) => update.$set;
  Razorpay.prototype.addResources = function () {
    this.payments = {
      fetch: async () => {
        fetchCalls += 1;
        return {
          id: "pay_Race1",
          order_id: "order_CaptureRace1",
          amount: 5000,
          currency: "INR",
          status: fetchCalls === 1 ? "authorized" : "captured",
          method: "upi",
        };
      },
      capture: async () => {
        throw new Error("This payment has already been captured");
      },
    };
    this.orders = {};
  };

  try {
    const signature = createHmac("sha256", process.env.RAZORPAY_KEY_SECRET!)
      .update("order_CaptureRace1|pay_Race1")
      .digest("hex");
    const res = await fetch(`${baseUrl}/api/buyer/checkout/verify`, {
      method: "POST",
      headers: {
        Cookie: `token=${tokenFor()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        razorpayOrderId: "order_CaptureRace1",
        razorpayPaymentId: "pay_Race1",
        razorpaySignature: signature,
      }),
    });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).status, "completed");
    assert.equal(order.status, "completed");
    assert.equal(fetchCalls, 2);
  } finally {
    Order.findOne = savedOrderFindOne;
    Order.updateOne = savedOrderUpdateOne;
    Payment.findOneAndUpdate = savedPaymentUpsert;
    Razorpay.prototype.addResources = savedAddResources;
  }
});

test("refund webhook revokes order access on full refund and ignores partial refunds", async () => {
  const savedOrderFindOne = Order.findOne;
  const savedOrderUpdateOne = Order.updateOne;
  const savedPaymentUpdateOne = Payment.updateOne;

  const order = {
    _id: "order-refund-1",
    buyerId: buyerUser._id,
    noteId: "64c000000000000000000444",
    razorpayOrderId: "order_refund_rzp",
    razorpayPaymentId: "pay_refund_rzp",
    amountPaise: 5000,
    status: "completed",
  };
  let paymentStatus = "completed";

  Order.findOne = () => ({ select: async () => order });
  Order.updateOne = async (_filter, update) => {
    order.status = update.$set.status;
    return { modifiedCount: 1 };
  };
  Payment.updateOne = async (_filter, update) => {
    paymentStatus = update.$set.status;
    return { modifiedCount: 1 };
  };

  try {
    const partialBody = JSON.stringify({
      event: "refund.processed",
      payload: {
        refund: { entity: { id: "rfnd_1", payment_id: "pay_refund_rzp", amount: 1000 } },
      },
    });
    const partialSig = createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET!)
      .update(partialBody)
      .digest("hex");
    const partialRes = await fetch(`${baseUrl}/api/webhooks/razorpay`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-razorpay-signature": partialSig,
      },
      body: partialBody,
    });
    assert.equal(partialRes.status, 200);
    assert.equal(order.status, "completed");
    assert.equal(paymentStatus, "completed");

    const fullBody = JSON.stringify({
      event: "refund.processed",
      payload: {
        refund: { entity: { id: "rfnd_2", payment_id: "pay_refund_rzp", amount: 5000 } },
      },
    });
    const fullSig = createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET!)
      .update(fullBody)
      .digest("hex");
    const fullRes = await fetch(`${baseUrl}/api/webhooks/razorpay`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-razorpay-signature": fullSig,
      },
      body: fullBody,
    });
    assert.equal(fullRes.status, 200);
    assert.equal(order.status, "cancelled");
    assert.equal(paymentStatus, "refunded");
  } finally {
    Order.findOne = savedOrderFindOne;
    Order.updateOne = savedOrderUpdateOne;
    Payment.updateOne = savedPaymentUpdateOne;
  }
});

test("createNoteCheckout cancels unpaid mismatched pending checkout and replaces it cleanly", async () => {
  const savedNoteFindOne = Note.findOne;
  const savedOrderFind = Order.find;
  const savedOrderCreate = Order.create;
  const savedOrderUpdateOne = Order.updateOne;
  const savedPaymentCreate = Payment.create;
  const savedPaymentUpdateOne = Payment.updateOne;
  const savedAddResources = Razorpay.prototype.addResources;

  const noteId = "64c000000000000000000666";
  const oldOrderId = "local-old-pending-order";
  const newOrderId = "local-new-pending-order";
  let oldOrderCancelled = false;
  let oldPaymentFailed = false;
  let createdOrderInput = null;

  Note.findOne = () => ({
    select: () => ({
      lean: async () => ({
        _id: noteId,
        sellerId: "64c000000000000000000002",
        title: "Promo Note",
        pricePaise: 10000,
        promoCode: "SAVE50",
        discountPercent: 50,
        cloudinaryPublicId: "notes/promo.pdf",
      }),
    }),
  });
  Order.find = () => ({
    select: () => ({
      lean: async () => [
        {
          _id: oldOrderId,
          noteId,
          buyerId: buyerUser._id,
          activeCheckoutKey: `${buyerUser._id}:${noteId}`,
          razorpayOrderId: "order_old_unpaid",
          checkoutReady: true,
          amountPaise: 10000,
          promoCode: null,
          status: "pending",
          createdAt: new Date(),
        },
      ],
    }),
  });
  Order.updateOne = async (filter, update) => {
    if (filter._id === oldOrderId && update.$set?.status === "cancelled") {
      oldOrderCancelled = true;
    }
    return { modifiedCount: 1 };
  };
  Payment.updateOne = async (filter, update) => {
    if (filter.orderId === oldOrderId && update.$set?.status === "failed") {
      oldPaymentFailed = true;
    }
    return { modifiedCount: 1 };
  };
  Order.create = async (input) => {
    createdOrderInput = input;
    return { ...input, _id: newOrderId };
  };
  Payment.create = async () => ({ _id: "new-payment" });
  Razorpay.prototype.addResources = function () {
    this.orders = {
      fetchPayments: async () => ({ items: [] }),
      create: async (payload) => ({ id: "order_new_rzp", amount: payload.amount }),
    };
    this.payments = {};
  };

  try {
    const res = await fetch(`${baseUrl}/api/buyer/notes/${noteId}/checkout`, {
      method: "POST",
      headers: {
        Cookie: `token=${tokenFor()}`,
        "Idempotency-Key": "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ promoCode: "SAVE50" }),
    });
    const body = await res.json();
    assert.equal(res.status, 201);
    assert.equal(oldOrderCancelled, true);
    assert.equal(oldPaymentFailed, true);
    assert.equal(createdOrderInput.amountPaise, 5000);
    assert.equal(body.checkout.razorpayOrderId, "order_new_rzp");
    assert.equal(body.checkout.amount, 5000);
  } finally {
    Note.findOne = savedNoteFindOne;
    Order.find = savedOrderFind;
    Order.create = savedOrderCreate;
    Order.updateOne = savedOrderUpdateOne;
    Payment.create = savedPaymentCreate;
    Payment.updateOne = savedPaymentUpdateOne;
    Razorpay.prototype.addResources = savedAddResources;
  }
});

test("JSON responses over 1KB are compressed when client sends Accept-Encoding: gzip", async () => {
  const savedFind = Note.find;
  const largeNotes = Array.from({ length: 20 }, (_, idx) => ({
    _id: `64c0000000000000000002${String(idx).padStart(2, "0")}`,
    title: `Comprehensive Study Guide Volume ${idx + 1}`,
    subject: "Computer Science",
    description: "Detailed lecture notes covering algorithms, data structures, databases, and distributed systems.",
    pricePaise: 15000,
    demoCloudinaryPublicId: null,
  }));
  Note.find = () => ({
    select() { return this; },
    populate() { return this; },
    sort() { return this; },
    limit() { return this; },
    lean: async () => largeNotes,
  });

  try {
    const res = await fetch(`${baseUrl}/api/buyer/notes`, {
      headers: {
        Cookie: `token=${tokenFor()}`,
        "Accept-Encoding": "gzip",
      },
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("content-encoding"), "gzip");
    assert.match(res.headers.get("vary") ?? "", /Accept-Encoding/i);
    const body = await res.json();
    assert.equal(body.notes.length, 20);
  } finally {
    Note.find = savedFind;
  }
});
