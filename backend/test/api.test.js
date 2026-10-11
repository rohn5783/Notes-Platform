import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import jwt from "jsonwebtoken";

process.env.JWT_SECRET = "test-only-secret-that-is-long-enough-for-hmac";
process.env.NODE_ENV = "test";
process.env.CLIENT_ORIGIN = "http://localhost:5173";
process.env.TRUST_PROXY_HOPS = "0";
process.env.RAZORPAY_WEBHOOK_SECRET = "test-webhook-secret";
process.env.GOOGLE_CLIENT_ID = "test-google-client-id";

const { default: app } = await import("../src/app.js");
const { default: User } = await import("../model/user.model.js");

const users = new Map([
  [
    "64c000000000000000000001",
    {
      _id: "64c000000000000000000001",
      username: "buyer_test",
      displayName: "Test Buyer",
      email: "buyer@example.com",
      role: "buyer",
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
      tokenVersion: 0,
    },
  ],
]);

const originalFindById = User.findById;
const originalFindOne = User.findOne;
let server;
let baseUrl;

before(async () => {
  User.findById = (id) => ({
    select: async () => users.get(String(id)) ?? null,
  });

  server = createServer(app);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  User.findById = originalFindById;
  User.findOne = originalFindOne;
  if (server?.listening) {
    await new Promise((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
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
  assert.deepEqual(await response.json(), { message: "API is running" });
});

test("ping endpoint reports that the server is awake", async () => {
  const response = await request("/api/ping");

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: "Server is awake!" });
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

test("revoked sessions are rejected using the user's current token version", async () => {
  const response = await request("/api/buyer/notes", {
    userId: "64c000000000000000000001",
    headers: { Cookie: `token=${tokenFor("64c000000000000000000001", 1)}` },
  });

  assert.equal(response.status, 401);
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

test("registration normalizes the email and returns a session cookie", async () => {
  const savedFindOne = User.findOne;
  const savedCreate = User.create;
  User.findOne = async () => null;
  User.create = async (input) => ({
    ...input,
    _id: "64c000000000000000000004",
    displayName: "",
    tokenVersion: 0,
  });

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
    assert.match(response.headers.get("set-cookie") ?? "", /HttpOnly/i);
  } finally {
    User.findOne = savedFindOne;
    User.create = savedCreate;
  }
});

test("login sets an httpOnly session cookie without returning the token", async () => {
  const user = {
    ...users.get("64c000000000000000000001"),
    comparePassword: async (password) => password === "correct-password",
  };
  User.findOne = () => ({ select: async () => user });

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

test("seller note creation validates fields before writing", async () => {
  const response = await request("/api/seller/notes", {
    method: "POST",
    userId: "64c000000000000000000002",
    body: JSON.stringify({
      title: "Exam notes",
      subject: "Math",
      priceCents: -1,
    }),
  });

  assert.equal(response.status, 400);
  assert.match((await response.json()).message, /price/i);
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

test("checkout rejects an invalid note id before contacting payment services", async () => {
  const response = await request("/api/buyer/notes/not-an-id/checkout", {
    method: "POST",
    userId: "64c000000000000000000001",
    headers: { "Idempotency-Key": "d4e8cc21-2559-4c50-b8d9-1c517d57a8b0" },
    body: "{}",
  });

  assert.equal(response.status, 404);
});

test("payment verification rejects malformed provider identifiers", async () => {
  const response = await request("/api/buyer/checkout/verify", {
    method: "POST",
    userId: "64c000000000000000000001",
    body: JSON.stringify({ razorpayOrderId: "invalid" }),
  });

  assert.equal(response.status, 400);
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
