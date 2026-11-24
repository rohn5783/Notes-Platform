import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import jwt from "jsonwebtoken";
import { PDFDocument } from "pdf-lib";
import { applyBuyerWatermark } from "../src/features/buyer/services/watermark.service.js";

process.env.JWT_SECRET = "test-only-secret-that-is-long-enough-for-hmac";
process.env.NODE_ENV = "test";
process.env.CLIENT_ORIGIN = "http://localhost:5173";
process.env.TRUST_PROXY_HOPS = "0";

const { default: app } = await import("../src/app.js");
const { default: User } = await import("../src/features/auth/user.model.js");
const { default: Note } = await import("../src/features/notes/note.model.js");
const { default: Order } = await import("../src/features/orders/order.model.js");

const testBuyerId = "64c000000000000000000001";
const testSellerId = "64c000000000000000000002";
const testNoteId = "64c000000000000000000003";

let baseUrl;

before(async () => {
  // Mock User.findById
  User.findById = (id) => ({
    select: async () => {
      if (String(id) === testBuyerId) {
        return {
          _id: testBuyerId,
          email: "buyer@example.com",
          username: "buyer_test",
          role: "buyer",
          emailVerified: true,
          tokenVersion: 0,
        };
      }
      return null;
    },
  });

  baseUrl = await app.listen({ port: 0, host: "127.0.0.1" });
});

after(async () => {
  await app.close();
});

function signToken(userId, role = "buyer") {
  return jwt.sign(
    { userId, role, tokenVersion: 0 },
    process.env.JWT_SECRET,
    { expiresIn: "1h" },
  );
}

test("applyBuyerWatermark draws dynamic watermark across all pages in memory", async () => {
  const testDoc = await PDFDocument.create();
  testDoc.addPage([600, 800]);
  testDoc.addPage([800, 600]);
  testDoc.addPage([595.28, 841.89]);
  const originalBytes = Buffer.from(await testDoc.save());

  const buyerEmail = "student.buyer@university.edu";
  const watermarkedBuffer = await applyBuyerWatermark(originalBytes, buyerEmail);

  assert.ok(Buffer.isBuffer(watermarkedBuffer));
  assert.ok(watermarkedBuffer.length > originalBytes.length);

  const reloadedDoc = await PDFDocument.load(watermarkedBuffer);
  assert.equal(reloadedDoc.getPageCount(), 3);
});

test("GET /api/notes/offline-download/:noteId rejects unauthenticated requests", async () => {
  const res = await fetch(`${baseUrl}/api/notes/offline-download/${testNoteId}`);
  assert.equal(res.status, 401);
});

test("GET /api/notes/offline-download/:noteId rejects non-purchased access with 403", async () => {
  // Mock Note.findOne
  Note.findOne = () => ({
    select: () => ({
      lean: async () => ({
        _id: testNoteId,
        title: "Calculus III",
        status: "published",
        sellerId: testSellerId,
      }),
    }),
  });

  // Mock Order.exists to return null (not purchased)
  Order.exists = async () => null;

  const token = signToken(testBuyerId);
  const res = await fetch(`${baseUrl}/api/notes/offline-download/${testNoteId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  assert.equal(res.status, 403);
  const json = await res.json();
  assert.equal(json.success, false);
  assert.match(json.message, /purchase is required/i);
});

test("GET /api/notes/offline-download/:noteId serves watermarked PDF for completed purchases", async () => {
  // Mock Note.findOne
  Note.findOne = () => ({
    select: () => ({
      lean: async () => ({
        _id: testNoteId,
        title: "Advanced Thermodynamics",
        subject: "Physics",
        status: "published",
        sellerId: testSellerId,
      }),
    }),
  });

  // Mock Order.exists to return truthy
  Order.exists = async () => ({ _id: "64c000000000000000000099" });

  const token = signToken(testBuyerId);
  const res = await fetch(`${baseUrl}/api/notes/offline-download/${testNoteId}`, {
    headers: { Authorization: `Bearer ${token}` },
  });

  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "application/pdf");
  assert.match(res.headers.get("content-disposition"), /^inline;/);
  assert.match(res.headers.get("cache-control"), /no-store/);

  const arrayBuf = await res.arrayBuffer();
  assert.ok(arrayBuf.byteLength > 0);

  // Validate that the returned stream is a valid PDF
  const loadedPdf = await PDFDocument.load(arrayBuf);
  assert.ok(loadedPdf.getPageCount() >= 1);
});
