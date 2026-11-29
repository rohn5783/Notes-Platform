import crypto from "node:crypto";
import Razorpay from "razorpay";

let cachedRazorpayClient: InstanceType<typeof Razorpay> | null = null;
let cachedCredentials = "";

export function hasRazorpayConfig() {
  return Boolean(
    process.env.RAZORPAY_KEY_ID &&
    process.env.RAZORPAY_KEY_SECRET,
  );
}

export function getRazorpayClient() {
  if (!hasRazorpayConfig()) return null;

  const keyId = process.env.RAZORPAY_KEY_ID!;
  const keySecret = process.env.RAZORPAY_KEY_SECRET!;

  // Tests patch Razorpay.prototype.addResources per-case, so skip singleton reuse in test mode.
  if (process.env.NODE_ENV === "test") {
    return new Razorpay({ key_id: keyId, key_secret: keySecret });
  }

  const credentialsKey = `${keyId}\0${keySecret}`;
  if (!cachedRazorpayClient || cachedCredentials !== credentialsKey) {
    cachedRazorpayClient = new Razorpay({
      key_id: keyId,
      key_secret: keySecret,
    });
    cachedCredentials = credentialsKey;
  }
  return cachedRazorpayClient;
}

export function verifyRazorpayCheckoutSignature(orderId, paymentId, signature) {
  if (
    !hasRazorpayConfig() ||
    typeof orderId !== "string" || !orderId ||
    typeof paymentId !== "string" || !paymentId ||
    typeof signature !== "string" || !/^[a-f0-9]{64}$/i.test(signature)
  ) {
    return false;
  }
  const expected = crypto
    .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET!)
    .update(`${orderId}|${paymentId}`)
    .digest();
  const supplied = Buffer.from(signature, "hex");
  return expected.length === supplied.length && crypto.timingSafeEqual(expected, supplied);
}

export function verifyRazorpayWebhookSignature(rawBody, signature) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (
    !secret ||
    !Buffer.isBuffer(rawBody) ||
    rawBody.length === 0 ||
    typeof signature !== "string" ||
    !/^[a-f0-9]{64}$/i.test(signature)
  ) {
    return false;
  }
  const expected = crypto.createHmac("sha256", secret).update(rawBody).digest();
  const supplied = Buffer.from(signature, "hex");
  return expected.length === supplied.length && crypto.timingSafeEqual(expected, supplied);
}
