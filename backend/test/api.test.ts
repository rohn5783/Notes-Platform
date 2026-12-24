import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { PassThrough } from "node:stream";
import { after, before, test } from "node:test";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import Razorpay from "razorpay";
import { createVerificationToken } from "../src/features/auth/auth.controller.js";
import { verifyRazorpayCheckoutSignature, verifyRazorpayWebhookSignature } from "../src/config/razorpay.js";

process.env.JWT_SECRET = "test-only-secret-that-is-long-enough-for-hmac";
process.env.NODE_ENV = "test";
process.env.CLIENT_ORIGIN = "http://localhost:5173";
process.env.TRUST_PROXY_HOPS = "0";
process.env.RAZORPAY_WEBHOOK_SECRET = "test-webhook-secret";
process.env.RAZORPAY_KEY_ID = "rzp_test_example";
process.env.RAZORPAY_KEY_SECRET = "test-payment-secret";
process.env.GOOGLE_CLIENT_ID = "test-google-client-id";
process.env.CLOUDINARY_CLOUD_NAME = "test-cloud";
process.env.CLOUDINARY_API_KEY = "test-key";
process.env.CLOUDINARY_API_SECRET = "test-secret";

const {
  fulfillOrder,
  reconcilePendingOrders,
  recordCapturedPayment,
  recordFailedPayment,
} = await import("../src/features/buyer/buyer.controller.js");
const { default: app } = await import("../src/app.js");
const { default: User } = await import("../src/features/auth/user.model.js");
const { default: Note } = await import("../src/features/notes/note.model.js");
const { default: Order } = await import("../src/features/orders/order.model.js");
const { default: Payment } = await import("../src/features/orders/payment.model.js");
const { v2: cloudinary } = await import("cloudinary");

const users = new Map([
  [
    "64c000000000000000000001",
    {
      _id: "64c000000000000000000001",
      username: "buyer_test",
      displayName: "Test Buyer",
      email: "buyer@example.com",
      role: "buyer",
      emailVerified: true,
      tokenVersion: 0,
    },
  ],
  [
    "64c000000000000000000002",
    {
      _id: "64c000000000000000000002",
      username: "seller_test",
      displayName: "Test Seller",
      email: "seller@example.com",
      role: "seller",
      emailVerified: true,
      tokenVersion: 0,
    },
  ],
]);

const originalFindById = User.findById;
const originalFindOne = User.findOne;
let baseUrl;

before(async () => {
  User.findById = (id) => {
    const record = users.get(String(id)) ?? null;
    return {
      select: async () => record,
      then: (resolve, reject) => Promise.resolve(record).then(resolve, reject),
    };
  };

  baseUrl = await app.listen({ port: 0, host: "127.0.0.1" });
});

after(async () => {
  User.findById = originalFindById;
  User.findOne = originalFindOne;
  await app.close();
});

function tokenFor(userId, tokenVersion = 0) {
  return jwt.sign({ userId, tokenVersion }, process.env.JWT_SECRET, {
    expiresIn: "5m",
  });
}

async function request(path, { userId, ...options } = {}) {
  const headers = new Headers(options.headers);
  if (userId && !headers.has("Cookie"))
    headers.set("Cookie", `token=${tokenFor(userId)}`);
  if (
    options.body &&
    typeof options.body === "string" &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }
  return fetch(`${baseUrl}${path}`, { ...options, headers });
}

test("API root responds with a basic availability message", async () => {
  const response = await request("/");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.equal(response.headers.get("x-frame-options"), "SAMEORIGIN");
  assert.equal(response.headers.get("x-powered-by"), null);
  assert.match(response.headers.get("content-security-policy"), /object-src 'none'/);
  assert.deepEqual(await response.json(), { message: "API is running" });
});

test("ping endpoint reports that the server is awake", async () => {
  const response = await request("/api/ping");

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "Server is awake!" });
});

test("API health endpoint responds immediately without database readiness", async () => {
  const response = await request("/api/health");

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
});

test("health endpoint responds immediately", async () => {
  const response = await request("/health");

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "ok" });
});

test("health endpoints separate liveness from database readiness", async () => {
  const live = await request("/health/live");
  const ready = await request("/health/ready");
  assert.equal(live.status, 200);
  assert.equal(ready.status, 503);
  assert.deepEqual((await ready.json()).dependencies, { mongodb: "down" });
  assert.ok(live.headers.get("x-request-id"));
});

test("public config exposes the Google client ID without a client secret", async () => {
  const response = await request("/api/config/public");
  const config = await response.json();

  assert.equal(response.status, 200);
  assert.equal(config.googleClientId, "test-google-client-id");
  assert.equal("googleClientSecret" in config, false);
});

test("buyer and seller routes reject requests without a session", async () => {
  const buyerResponse = await request("/api/buyer/notes");
  const sellerResponse = await request("/api/seller/notes");

  assert.equal(buyerResponse.status, 401);
  assert.equal(sellerResponse.status, 401);
});

test("buyer orders reject unsupported status filters before querying purchases", async () => {
  const response = await request("/api/buyer/orders?status=unknown", {
    userId: "64c000000000000000000001",
  });

  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), {
    success: false,
    message: "Invalid order status filter.",
  });
});

test("revoked sessions are rejected using the user's current token version", async () => {
  const response = await request("/api/buyer/notes", {
    userId: "64c000000000000000000001",
    headers: { Cookie: `token=${tokenFor("64c000000000000000000001", 1)}` },
  });

  assert.equal(response.status, 401);
});

test("unverified users cannot access buyer APIs", async () => {
  const user = users.get("64c000000000000000000001");
  user.emailVerified = false;
  try {
    const response = await request("/api/buyer/notes", { userId: user._id });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).code, "EMAIL_VERIFICATION_REQUIRED");
  } finally {
    user.emailVerified = true;
  }
});

test("buyer and seller roles cannot access each other's routes", async () => {
  const buyerOnSellerRoute = await request("/api/seller/notes", {
    userId: "64c000000000000000000001",
  });
  const sellerOnBuyerRoute = await request("/api/buyer/notes", {
    userId: "64c000000000000000000002",
  });

  assert.equal(buyerOnSellerRoute.status, 403);
  assert.equal(sellerOnBuyerRoute.status, 403);
});

test("registration rejects malformed account details before database access", async () => {
  const response = await request("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ username: "x", email: "bad", password: "short" }),
  });

  assert.equal(response.status, 400);
  assert.match((await response.json()).message, /username/i);
});

test("password registration cannot create a seller account", async () => {
  const response = await request("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({
      username: "new_seller",
      email: "seller@example.com",
      password: "long-enough-password",
      role: "seller",
      sellerRegistrationCode: "wrong-code",
    }),
  });

  assert.equal(response.status, 403);
});

test("registration stores a hashed verification token and does not start a session", async () => {
  const savedFindOne = User.findOne;
  const savedCreate = User.create;
  const savedUpdateOne = User.updateOne;
  let createdUser;
  User.findOne = async () => null;
  User.create = async (input) => (createdUser = {
    ...input, _id: "64c000000000000000000004", displayName: "", tokenVersion: 0,
    save: async () => {},
  });
  User.updateOne = async () => ({ modifiedCount: 1 });

  try {
    const response = await request("/api/auth/register", {
      method: "POST",
      body: JSON.stringify({
        username: "new_buyer",
        email: "  NEW@example.com ",
        password: "correct-password",
      }),
    });
    const payload = await response.json();

    assert.equal(response.status, 201);
    assert.equal(payload.user.email, "new@example.com");
    assert.equal(payload.user.emailVerified, false);
    assert.equal(payload.verificationEmailSent, false);
    assert.equal(response.headers.get("set-cookie"), null);
    assert.match(createdUser.emailVerificationToken, /^[a-f0-9]{64}$/);
    assert.equal("emailVerificationToken" in payload.user, false);
  } finally {
    User.findOne = savedFindOne;
    User.create = savedCreate;
    User.updateOne = savedUpdateOne;
  }
});

test("verification tokens are unpredictable and stored as SHA-256 hashes", () => {
  const first = createVerificationToken();
  const second = createVerificationToken();
  assert.match(first.token, /^[a-f0-9]{64}$/);
  assert.match(first.tokenHash, /^[a-f0-9]{64}$/);
  assert.notEqual(first.token, first.tokenHash);
  assert.notEqual(first.token, second.token);
});

test("email verification consumes an unexpired token once", async () => {
  const savedFindOneAndUpdate = User.findOneAndUpdate;
  const rawToken = "a".repeat(64);
  let consumed = false;
  User.findOneAndUpdate = async (filter, update) => {
    assert.equal(filter.emailVerificationToken, createHash("sha256").update(rawToken).digest("hex"));
    assert.ok(filter.emailVerificationExpires.$gt instanceof Date);
    assert.equal(update.$set.emailVerified, true);
    assert.ok(update.$unset.emailVerificationToken);
    if (consumed) return null;
    consumed = true;
    return { _id: "user-id" };
  };
  try {
    const success = await request("/api/auth/verify-email", {
      method: "POST", body: JSON.stringify({ token: rawToken }),
    });
    assert.equal(success.status, 200);
    const repeated = await request("/api/auth/verify-email", {
      method: "POST", body: JSON.stringify({ token: rawToken }),
    });
    assert.equal(repeated.status, 400);
  } finally {
    User.findOneAndUpdate = savedFindOneAndUpdate;
  }
});

test("expired verification tokens are rejected by the database expiry predicate", async () => {
  const savedFindOneAndUpdate = User.findOneAndUpdate;
  User.findOneAndUpdate = async (filter) => {
    assert.ok(filter.emailVerificationExpires.$gt instanceof Date);
    return null;
  };
  try {
    const response = await request("/api/auth/verify-email", {
      method: "POST", body: JSON.stringify({ token: "b".repeat(64) }),
    });
    assert.equal(response.status, 400);
  } finally {
    User.findOneAndUpdate = savedFindOneAndUpdate;
  }
});

test("verification resend does not reveal whether an email is registered", async () => {
  const savedFindOne = User.findOne;
  User.findOne = () => ({ select: async () => null });
  try {
    const response = await request("/api/auth/resend-verification", {
      method: "POST", body: JSON.stringify({ email: "unknown@example.com" }),
    });
    assert.equal(response.status, 202);
    assert.match((await response.json()).message, /if an unverified account exists/i);
  } finally {
    User.findOne = savedFindOne;
  }
});

test("verification resend observes the one-minute cooldown", async () => {
  const savedFindOne = User.findOne;
  User.findOne = () => ({ select: async () => ({
    emailVerified: false,
    emailVerificationSentAt: new Date(),
  }) });
  try {
    const response = await request("/api/auth/resend-verification", {
      method: "POST", body: JSON.stringify({ email: "buyer@example.com" }),
    });
    assert.equal(response.status, 202);
    assert.match((await response.json()).message, /if an unverified account exists/i);
  } finally {
    User.findOne = savedFindOne;
  }
});

test("login sets an httpOnly session cookie without returning the token", async () => {
  const user = {
    ...users.get("64c000000000000000000001"),
    emailVerified: true,
    password: await bcrypt.hash("correct-password", 4),
  };
  let leanCalled = false;
  User.findOne = () => ({
    select: () => ({
      lean: async () => {
        leanCalled = true;
        return user;
      },
    }),
  });

  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    const response = await request("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: " BUYER@example.com ",
        password: "correct-password",
      }),
    });
    const payload = await response.json();
    const cookie = response.headers.get("set-cookie") ?? "";

    assert.equal(response.status, 200);
    assert.equal(leanCalled, true);
    assert.equal(payload.user.role, "buyer");
    assert.equal("password" in payload.user, false);
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /Secure/i);
    assert.equal(
      JSON.stringify(payload).includes(cookie.split(";")[0].split("=")[1]),
      false,
    );
  } finally {
    process.env.NODE_ENV = previousNodeEnv;
    User.findOne = originalFindOne;
  }
});

test("mobile opt-in login returns bearer JWT that authenticates /api/auth/me", async () => {
  const user = {
    ...users.get("64c000000000000000000001"),
    emailVerified: true,
    password: await bcrypt.hash("correct-password", 4),
  };
  User.findOne = () => ({
    select: () => ({
      lean: async () => user,
    }),
  });

  try {
    const loginRes = await request("/api/auth/login", {
      method: "POST",
      headers: { "X-Client-Type": "mobile" },
      body: JSON.stringify({
        email: "buyer@example.com",
        password: "correct-password",
      }),
    });
    const loginPayload = await loginRes.json();
    assert.equal(loginRes.status, 200);
    assert.equal(typeof loginPayload.token, "string");
    assert.ok(loginPayload.token.length > 20);
    assert.equal(loginPayload.user.role, "buyer");

    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${loginPayload.token}` },
    });
    const mePayload = await meRes.json();
    assert.equal(meRes.status, 200);
    assert.equal(mePayload.user.email, "buyer@example.com");
  } finally {
    User.findOne = originalFindOne;
  }
});

test("seller note creation validates fields before writing", async () => {
  const response = await request("/api/seller/notes", {
    method: "POST",
    userId: "64c000000000000000000002",
    body: JSON.stringify({
      title: "Exam notes",
      subject: "Math",
      pricePaise: -1,
    }),
  });

  assert.equal(response.status, 400);
  assert.match((await response.json()).message, /price/i);
});

test("note prices remain exact integer INR paise for whole and fractional rupees", async () => {
  const savedCreate = Note.create;
  const createdPrices = [];
  Note.create = async (input) => {
    createdPrices.push(input.pricePaise);
    return { ...input, _id: `note-${createdPrices.length}` };
  };
  try {
    for (const pricePaise of [10000, 9950]) {
      const response = await request("/api/seller/notes", {
        method: "POST", userId: "64c000000000000000000002",
        body: JSON.stringify({ title: "Exam notes", subject: "Math", pricePaise }),
      });
      assert.equal(response.status, 201);
    }
    assert.deepEqual(createdPrices, [10000, 9950]);
  } finally {
    Note.create = savedCreate;
  }
});

test("seller upload rejects non-PDF content", async () => {
  const response = await request(
    "/api/seller/notes/64c000000000000000000003/file",
    {
      method: "PUT",
      userId: "64c000000000000000000002",
      headers: { "Content-Type": "application/pdf" },
      body: Buffer.from("not a PDF"),
    },
  );

  assert.equal(response.status, 415);
});

test("buyers cannot upload seller PDFs", async () => {
  const response = await request(
    "/api/seller/notes/64c000000000000000000003/file",
    {
      method: "PUT", userId: "64c000000000000000000001",
      headers: { "Content-Type": "application/pdf" }, body: Buffer.from("%PDF-1.7"),
    },
  );
  assert.equal(response.status, 403);
});

test("buyers without a completed purchase cannot download protected notes", async () => {
  const savedExists = Order.exists;
  Order.exists = async () => false;
  try {
    const response = await request("/api/buyer/notes/64c000000000000000000003/file", {
      userId: "64c000000000000000000001",
    });
    assert.equal(response.status, 403);
    assert.match((await response.json()).message, /completed purchase/i);
  } finally {
    Order.exists = savedExists;
  }
});

test("failed and repeated PDF uploads retry the same seller draft", async () => {
  const savedFindOne = Note.findOne;
  const savedExists = Order.exists;
  const savedUploadStream = cloudinary.uploader.upload_stream;
  const savedDestroy = cloudinary.uploader.destroy;
  const note = {
    _id: "64c000000000000000000003",
    title: "Exam notes",
    status: "draft",
    cloudinaryPublicId: null,
    save: async () => {},
  };
  const queriedIds = [];
  let uploadAttempts = 0;
  Note.findOne = (query) => {
    queriedIds.push(String(query._id));
    return { select: async () => note };
  };
  Order.exists = async () => false;
  cloudinary.uploader.destroy = async () => ({ result: "ok" });
  cloudinary.uploader.upload_stream = (_options, callback) => {
    const stream = new PassThrough();
    const attempt = ++uploadAttempts;
    stream.on("finish", () => {
      if (attempt === 1) callback(new Error("mock storage outage"));
      else callback(null, { public_id: `mock-note-${attempt}`, asset_id: `mock-asset-${attempt}` });
    });
    return stream;
  };
  try {
    const sendUpload = () => request(`/api/seller/notes/${note._id}/file`, {
      method: "PUT", userId: "64c000000000000000000002",
      headers: { "Content-Type": "application/pdf" }, body: Buffer.from("%PDF-1.7\nmock file"),
    });
    const failed = await sendUpload();
    assert.equal(failed.status, 500);
    assert.equal(note.status, "draft");
    const retried = await sendUpload();
    const repeated = await sendUpload();
    assert.equal(retried.status, 200);
    assert.equal(repeated.status, 200);
    assert.equal(note.status, "published");
    assert.equal(uploadAttempts, 3);
    assert.deepEqual(queriedIds, [note._id, note._id, note._id]);
  } finally {
    Note.findOne = savedFindOne;
    Order.exists = savedExists;
    cloudinary.uploader.upload_stream = savedUploadStream;
    cloudinary.uploader.destroy = savedDestroy;
  }
});

test("seller cover uploads validate image bytes, replace old images, and can be removed", async () => {
  const savedFindOne = Note.findOne;
  const savedUploadStream = cloudinary.uploader.upload_stream;
  const savedDestroy = cloudinary.uploader.destroy;
  const note = {
    _id: "64c000000000000000000003",
    status: "published",
    coverImageUrl: "https://res.cloudinary.com/test/old-cover.jpg",
    coverImagePublicId: "old-cover",
    save: async () => {},
  };
  let uploadOptions;
  const deletedAssets = [];
  Note.findOne = () => ({ select: async () => note });
  cloudinary.uploader.upload_stream = (options, callback) => {
    uploadOptions = options;
    const stream = new PassThrough();
    stream.on("finish", () => callback(null, {
      public_id: "new-cover",
      secure_url: "https://res.cloudinary.com/test/new-cover.png",
    }));
    return stream;
  };
  cloudinary.uploader.destroy = async (publicId, options) => {
    deletedAssets.push({ publicId, options });
    return { result: "ok" };
  };

  try {
    const invalid = await request(`/api/seller/notes/${note._id}/cover`, {
      method: "PUT",
      userId: "64c000000000000000000002",
      headers: { "Content-Type": "image/png" },
      body: Buffer.from("not an image"),
    });
    assert.equal(invalid.status, 415);

    const png = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      Buffer.alloc(20),
    ]);
    const uploaded = await request(`/api/seller/notes/${note._id}/cover`, {
      method: "PUT",
      userId: "64c000000000000000000002",
      headers: { "Content-Type": "image/png" },
      body: png,
    });
    assert.equal(uploaded.status, 200);
    assert.equal((await uploaded.json()).coverImageUrl, note.coverImageUrl);
    assert.equal(note.coverImagePublicId, "new-cover");
    assert.equal(uploadOptions.resource_type, "image");
    assert.deepEqual(deletedAssets[0], {
      publicId: "old-cover",
      options: { resource_type: "image", invalidate: true },
    });

    const removed = await request(`/api/seller/notes/${note._id}/cover`, {
      method: "DELETE",
      userId: "64c000000000000000000002",
    });
    assert.equal(removed.status, 200);
    assert.equal(note.coverImageUrl, null);
    assert.equal(note.coverImagePublicId, null);
    assert.equal(deletedAssets[1].publicId, "new-cover");
  } finally {
    Note.findOne = savedFindOne;
    cloudinary.uploader.upload_stream = savedUploadStream;
    cloudinary.uploader.destroy = savedDestroy;
  }
});

test("deleting a note also deletes its Cloudinary cover image", async () => {
  const savedFindOne = Note.findOne;
  const savedDeleteOne = Note.deleteOne;
  const savedExists = Order.exists;
  const savedDestroy = cloudinary.uploader.destroy;
  const note = {
    _id: "64c000000000000000000003",
    cloudinaryPublicId: null,
    demoCloudinaryPublicId: null,
    coverImageUrl: "https://res.cloudinary.com/test/cover.jpg",
    coverImagePublicId: "note-cover-to-delete",
  };
  let deletedNote;
  let deletedCover;
  Note.findOne = () => ({ select: async () => note });
  Note.deleteOne = async (query) => {
    deletedNote = query;
    return { deletedCount: 1 };
  };
  Order.exists = async () => false;
  cloudinary.uploader.destroy = async (publicId, options) => {
    deletedCover = { publicId, options };
    return { result: "ok" };
  };

  try {
    const response = await request(`/api/seller/notes/${note._id}`, {
      method: "DELETE",
      userId: "64c000000000000000000002",
    });
    assert.equal(response.status, 200);
    assert.deepEqual(deletedCover, {
      publicId: "note-cover-to-delete",
      options: { resource_type: "image", invalidate: true },
    });
    assert.equal(String(deletedNote._id), note._id);
  } finally {
    Note.findOne = savedFindOne;
    Note.deleteOne = savedDeleteOne;
    Order.exists = savedExists;
    cloudinary.uploader.destroy = savedDestroy;
  }
});

test("sellers can update note details while protected prices cannot change after purchase", async () => {
  const savedFindOne = Note.findOne;
  const savedExists = Order.exists;
  const note = {
    _id: "64c000000000000000000003",
    title: "Old title",
    subject: "Math",
    description: "",
    pricePaise: 10000,
    promoCode: null,
    discountPercent: null,
    save: async () => {},
  };
  Note.findOne = () => note;
  Order.exists = async () => false;

  try {
    const response = await request(`/api/seller/notes/${note._id}`, {
      method: "PATCH",
      userId: "64c000000000000000000002",
      body: JSON.stringify({
        title: "Updated title",
        subject: "Science",
        description: "Updated description",
        pricePaise: 10000,
      }),
    });
    assert.equal(response.status, 200);
    assert.equal(note.title, "Updated title");

    Order.exists = async () => true;
    const priceChange = await request(`/api/seller/notes/${note._id}`, {
      method: "PATCH",
      userId: "64c000000000000000000002",
      body: JSON.stringify({
        title: "Updated title",
        subject: "Science",
        description: "Updated description",
        pricePaise: 12000,
      }),
    });
    assert.equal(priceChange.status, 409);

    const buyerEdit = await request(`/api/seller/notes/${note._id}`, {
      method: "PATCH",
      userId: "64c000000000000000000001",
      body: JSON.stringify({
        title: "Unauthorized",
        subject: "Science",
        description: "",
        pricePaise: 10000,
      }),
    });
    assert.equal(buyerEdit.status, 403);
  } finally {
    Note.findOne = savedFindOne;
    Order.exists = savedExists;
  }
});

test("buyer catalog exposes per-note covers and keeps legacy notes valid", async () => {
  const savedFind = Note.find;
  const catalogNotes = [
    {
      _id: "64c000000000000000000003",
      title: "Covered notes",
      coverImageUrl: "https://res.cloudinary.com/test/covered.jpg",
      demoCloudinaryPublicId: null,
    },
    {
      _id: "64c000000000000000000004",
      title: "Legacy notes",
      demoCloudinaryPublicId: null,
    },
  ];
  Note.find = () => ({
    select() { return this; },
    populate() { return this; },
    sort() { return this; },
    limit() { return this; },
    lean: async () => catalogNotes,
  });

  try {
    const response = await request("/api/buyer/notes", {
      userId: "64c000000000000000000001",
    });
    const { notes } = await response.json();
    assert.equal(response.status, 200);
    assert.equal(notes[0].coverImageUrl, catalogNotes[0].coverImageUrl);
    assert.equal("coverImageUrl" in notes[1], false);
    assert.equal(notes[1].demoPageCount, 0);
  } finally {
    Note.find = savedFind;
  }
});

test("checkout rejects an invalid note id before contacting payment services", async () => {
  const response = await request("/api/buyer/notes/not-an-id/checkout", {
    method: "POST",
    userId: "64c000000000000000000001",
    headers: { "Idempotency-Key": "d4e8cc21-2559-4c50-b8d9-1c517d57a8b0" },
    body: "{}",
  });

  assert.equal(response.status, 404);
});

test("buyers cannot purchase their own notes", async () => {
  const savedFindOne = Note.findOne;
  Note.findOne = () => ({
    select: () => ({ lean: async () => ({
      _id: "64c000000000000000000003", sellerId: "64c000000000000000000001",
      title: "My notes", pricePaise: 10000, cloudinaryPublicId: "private-pdf",
    }) }),
  });
  try {
    const response = await request("/api/buyer/notes/64c000000000000000000003/checkout", {
      method: "POST", userId: "64c000000000000000000001",
      headers: { "Idempotency-Key": "b06f3e3a-2352-44aa-8d45-80b4b63f57f8" }, body: "{}",
    });
    assert.equal(response.status, 403);
  } finally {
    Note.findOne = savedFindOne;
  }
});

test("payment verification rejects malformed provider identifiers", async () => {
  const response = await request("/api/buyer/checkout/verify", {
    method: "POST",
    userId: "64c000000000000000000001",
    body: JSON.stringify({ razorpayOrderId: "invalid" }),
  });

  assert.equal(response.status, 400);
});

test("payment verification preserves its successful response for a single-note order", async () => {
  const originalOrderFindOne = Order.findOne;
  const originalOrderUpdateOne = Order.updateOne;
  const originalPaymentUpsert = Payment.findOneAndUpdate;
  const originalAddResources = Razorpay.prototype.addResources;
  const order = {
    _id: "local-single-note-order", noteId: "note-1", sellerId: "seller-1",
    buyerId: "buyer-1", razorpayOrderId: "order_singlenote",
    amountPaise: 1234, status: "pending",
  };
  const providerPayment = {
    id: "pay_singlenote", order_id: "order_singlenote", amount: 1234,
    currency: "INR", status: "captured", method: "card",
  };
  Order.findOne = () => ({
    select: () => ({
      lean: async () => order,
      then: (resolve, reject) => Promise.resolve(order).then(resolve, reject),
    }),
  });
  Order.updateOne = async (_filter, update) => {
    order.status = update.$set.status;
    return { modifiedCount: 1 };
  };
  Payment.findOneAndUpdate = async (_filter, update) => update.$set;
  Razorpay.prototype.addResources = function () {
    this.payments = { fetch: async () => providerPayment };
    this.orders = {};
  };
  try {
    const signature = createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
      .update(`${providerPayment.order_id}|${providerPayment.id}`)
      .digest("hex");
    const response = await request("/api/buyer/checkout/verify", {
      method: "POST",
      userId: "64c000000000000000000001",
      body: JSON.stringify({
        razorpayOrderId: providerPayment.order_id,
        razorpayPaymentId: providerPayment.id,
        razorpaySignature: signature,
      }),
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      success: true, status: "completed", orderId: order._id,
    });
    assert.equal(order.status, "completed");
  } finally {
    Order.findOne = originalOrderFindOne;
    Order.updateOne = originalOrderUpdateOne;
    Payment.findOneAndUpdate = originalPaymentUpsert;
    Razorpay.prototype.addResources = originalAddResources;
  }
});

test("Razorpay webhooks reject invalid signatures", async () => {
  const response = await request("/api/webhooks/razorpay", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-razorpay-signature": "0".repeat(64),
    },
    body: JSON.stringify({ event: "payment.captured" }),
  });

  assert.equal(response.status, 400);
});

test("Razorpay webhook validates the exact raw body signature", async () => {
  const body = JSON.stringify({ event: "payment.pending" });
  const signature = createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET)
    .update(body)
    .digest("hex");
  const response = await request("/api/webhooks/razorpay", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-razorpay-signature": signature,
    },
    body,
  });

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { success: true });
});

test("order.paid webhook fulfills its captured payment", async () => {
  const originalOrderFindOne = Order.findOne;
  const originalOrderUpdateOne = Order.updateOne;
  const originalPaymentUpsert = Payment.findOneAndUpdate;
  const order = {
    _id: "local-order-paid", sellerId: "seller-1", buyerId: "buyer-1",
    amountPaise: 1234, status: "pending",
  };
  Order.findOne = () => ({ select: async () => order });
  Order.updateOne = async (_filter, update) => {
    order.status = update.$set.status;
    return { modifiedCount: 1 };
  };
  Payment.findOneAndUpdate = async (_filter, update) => update.$set;
  try {
    const body = JSON.stringify({
      event: "order.paid",
      payload: {
        order: { entity: { id: "order_paid" } },
        payment: {
          entity: {
            id: "pay_paid", order_id: "order_paid", amount: 1234,
            currency: "INR", status: "captured", method: "card",
          },
        },
      },
    });
    const signature = createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET)
      .update(body)
      .digest("hex");
    const response = await request("/api/webhooks/razorpay", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-razorpay-signature": signature },
      body,
    });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { success: true });
    assert.equal(order.status, "completed");
  } finally {
    Order.findOne = originalOrderFindOne;
    Order.updateOne = originalOrderUpdateOne;
    Payment.findOneAndUpdate = originalPaymentUpsert;
  }
});

test("payment and webhook signatures accept matching secrets and reject altered payloads", () => {
  const orderId = "order_test123";
  const paymentId = "pay_test123";
  const checkoutSignature = createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
    .update(`${orderId}|${paymentId}`).digest("hex");
  assert.equal(verifyRazorpayCheckoutSignature(orderId, paymentId, checkoutSignature), true);
  assert.equal(verifyRazorpayCheckoutSignature(orderId, paymentId, "0".repeat(64)), false);
  const body = Buffer.from('{"event":"payment.captured"}');
  const webhookSignature = createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET).update(body).digest("hex");
  assert.equal(verifyRazorpayWebhookSignature(body, webhookSignature), true);
  assert.equal(verifyRazorpayWebhookSignature(Buffer.from(`${body.toString()} `), webhookSignature), false);
});

test("concurrent duplicate captured webhooks produce one completed payment", async () => {
  const originalOrderFindOne = Order.findOne;
  const originalOrderUpdateOne = Order.updateOne;
  const originalPaymentFindOne = Payment.findOne;
  const originalPaymentUpdateOne = Payment.updateOne;
  const originalPaymentUpsert = Payment.findOneAndUpdate;
  const order = {
    _id: "order-record-1", sellerId: "seller-1", buyerId: "buyer-1",
    amountPaise: 9950, status: "pending",
  };
  let paymentRecord = null;
  let completedTransitions = 0;
  let upsertAttempts = 0;
  Order.findOne = () => ({ select: async () => order });
  Order.updateOne = async (_filter, update) => {
    if (order.status !== "completed") {
      order.status = update.$set.status;
      completedTransitions += 1;
      return { modifiedCount: 1 };
    }
    return { modifiedCount: 0 };
  };
  Payment.findOne = () => ({ select: async () => paymentRecord });
  Payment.updateOne = async (_filter, update) => {
    if (paymentRecord.status !== "completed") paymentRecord = { ...paymentRecord, ...update.$set };
    return { modifiedCount: 1 };
  };
  Payment.findOneAndUpdate = async (_filter, update) => {
    upsertAttempts += 1;
    if (upsertAttempts === 2) throw Object.assign(new Error("unique key race"), { code: 11000 });
    paymentRecord = { ...(paymentRecord || {}), ...update.$set };
    return paymentRecord;
  };
  try {
    const captured = {
      id: "pay_capture_1", order_id: "order_provider_1", amount: 9950,
      currency: "INR", status: "captured", method: "card",
    };
    await Promise.all([recordCapturedPayment(captured), recordCapturedPayment(captured)]);
    assert.equal(order.status, "completed");
    assert.equal(paymentRecord.status, "completed");
    assert.equal(paymentRecord.providerReference, captured.id);
    assert.equal(completedTransitions, 1);
    assert.equal(upsertAttempts, 2);
  } finally {
    Order.findOne = originalOrderFindOne;
    Order.updateOne = originalOrderUpdateOne;
    Payment.findOne = originalPaymentFindOne;
    Payment.updateOne = originalPaymentUpdateOne;
    Payment.findOneAndUpdate = originalPaymentUpsert;
  }
});

test("payment persistence failure cannot complete an order, and failed attempts can retry", async () => {
  const originalOrderFindOne = Order.findOne;
  const originalOrderUpdateOne = Order.updateOne;
  const originalPaymentFindOne = Payment.findOne;
  const originalPaymentCreate = Payment.create;
  const originalPaymentUpsert = Payment.findOneAndUpdate;
  const originalPaymentUpdateOne = Payment.updateOne;
  const order = {
    _id: "order-record-2", sellerId: "seller-1", buyerId: "buyer-1",
    amountPaise: 5000, status: "pending",
  };
  let paymentRecord = null;
  let orderUpdateCount = 0;
  Order.findOne = () => ({ select: async () => order });
  Order.updateOne = async (_filter, update) => {
    orderUpdateCount += 1;
    order.status = update.$set.status;
    return { modifiedCount: 1 };
  };
  Payment.findOneAndUpdate = async (_filter, update) => {
    paymentRecord = { ...(paymentRecord || {}), ...update.$set };
    return paymentRecord;
  };
  Payment.findOne = () => ({ select: async () => paymentRecord });
  Payment.create = async (update) => (paymentRecord = { ...update });
  Payment.updateOne = async (_filter, update) => {
    if (paymentRecord?.status !== "completed") paymentRecord = { ...paymentRecord, ...update.$set };
    return { modifiedCount: 1 };
  };
  const mockPaymentUpsert = async (_filter, update) => {
    paymentRecord = { ...(paymentRecord || {}), ...update.$set };
    return paymentRecord;
  };
  const failure = {
    id: "pay_failed_1", order_id: "order_provider_2", amount: 5000,
    currency: "INR", status: "failed", method: "card",
  };
  const capture = { ...failure, id: "pay_capture_2", status: "captured" };
  try {
    Payment.findOneAndUpdate = async () => { throw new Error("mock database unavailable"); };
    await assert.rejects(recordCapturedPayment(capture), /database unavailable/);
    assert.equal(orderUpdateCount, 0);
    assert.equal(order.status, "pending");

    Payment.findOneAndUpdate = mockPaymentUpsert;
    await recordFailedPayment(failure);
    assert.equal(paymentRecord.status, "failed");
    await recordCapturedPayment(capture);
    assert.equal(paymentRecord.status, "completed");
    await recordFailedPayment({ ...failure, id: "pay_late_failure", status: "failed" });
    assert.equal(paymentRecord.status, "completed");
    assert.equal(order.status, "completed");
  } finally {
    Order.findOne = originalOrderFindOne;
    Order.updateOne = originalOrderUpdateOne;
    Payment.findOne = originalPaymentFindOne;
    Payment.create = originalPaymentCreate;
    Payment.findOneAndUpdate = originalPaymentUpsert;
    Payment.updateOne = originalPaymentUpdateOne;
  }
});

test("reconciliation fulfills captured payments and continues when Razorpay fails", async () => {
  const originalOrderFind = Order.find;
  const originalOrderFindOne = Order.findOne;
  const originalOrderUpdateOne = Order.updateOne;
  const originalPaymentUpsert = Payment.findOneAndUpdate;
  const originalWarn = console.warn;
  const pendingOrders = [
    { _id: "local-order-1", razorpayOrderId: "order_captured" },
    { _id: "local-order-2", razorpayOrderId: "order_unavailable" },
  ];
  const orders = new Map([
    ["order_captured", {
      _id: "local-order-1", sellerId: "seller-1", buyerId: "buyer-1",
      amountPaise: 2500, status: "pending",
    }],
    ["order_unavailable", {
      _id: "local-order-2", sellerId: "seller-1", buyerId: "buyer-1",
      amountPaise: 5000, status: "pending",
    }],
  ]);
  let savedPayment = null;
  Order.find = (filter) => {
    assert.equal(filter.status, "pending");
    assert.equal(filter.buyerId, "buyer-1");
    assert.ok(filter.createdAt.$gte instanceof Date);
    return { select: () => ({ lean: async () => pendingOrders }) };
  };
  Order.findOne = (filter) => ({ select: async () => orders.get(filter.razorpayOrderId) });
  Order.updateOne = async (filter, update) => {
    const order = [...orders.values()].find((item) => item._id === filter._id);
    if (order.status !== "completed") order.status = update.$set.status;
    return { modifiedCount: 1 };
  };
  Payment.findOneAndUpdate = async (_filter, update) => {
    savedPayment = update.$set;
    return savedPayment;
  };
  console.warn = () => {};
  try {
    await reconcilePendingOrders("buyer-1", {
      orders: {
        fetchPayments: async (razorpayOrderId) => {
          if (razorpayOrderId === "order_unavailable") throw new Error("provider unavailable");
          return {
            items: [{
              id: "pay_captured", order_id: razorpayOrderId, amount: 2500,
              currency: "INR", status: "captured", method: "card",
            }],
          };
        },
      },
    });
    assert.equal(orders.get("order_captured").status, "completed");
    assert.equal(orders.get("order_unavailable").status, "pending");
    assert.equal(savedPayment.providerReference, "pay_captured");
  } finally {
    Order.find = originalOrderFind;
    Order.findOne = originalOrderFindOne;
    Order.updateOne = originalOrderUpdateOne;
    Payment.findOneAndUpdate = originalPaymentUpsert;
    console.warn = originalWarn;
  }
});

test("fulfillment returns without touching an already completed order", async () => {
  const originalOrderFindOne = Order.findOne;
  const originalPaymentUpsert = Payment.findOneAndUpdate;
  const completedOrder = { status: "completed" };
  Order.findOne = () => ({ select: async () => completedOrder });
  Payment.findOneAndUpdate = async () => {
    assert.fail("completed orders must not rewrite payment records");
  };
  try {
    await fulfillOrder("order_already_done", "pay_already_done", {
      id: "pay_already_done", order_id: "order_already_done", status: "captured",
    });
  } finally {
    Order.findOne = originalOrderFindOne;
    Payment.findOneAndUpdate = originalPaymentUpsert;
  }
});
