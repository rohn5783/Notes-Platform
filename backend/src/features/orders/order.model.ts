import mongoose from "mongoose";

const orderSchema = new mongoose.Schema(
  {
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    buyerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
    },
    noteId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Note",
      required: true,
    },
    idempotencyKey: { type: String, maxlength: 64, select: false },
    activeCheckoutKey: { type: String, select: false },
    razorpayOrderId: { type: String, default: null, select: false },
    razorpayPaymentId: { type: String, default: null, select: false },
    checkoutReady: { type: Boolean, default: false, select: false },
    amountPaise: { type: Number, required: true, min: 0 },
    originalAmountPaise: { type: Number, min: 0, default: null },
    promoCode: { type: String, trim: true, uppercase: true, maxlength: 32, default: null },
    status: {
      type: String,
      enum: ["pending", "completed", "cancelled"],
      default: "pending",
      required: true,
      index: true,
    },
  },
  { timestamps: true },
);

orderSchema.index({ sellerId: 1, status: 1, createdAt: -1 });
orderSchema.index({ buyerId: 1, status: 1, createdAt: -1 });
orderSchema.index({ buyerId: 1, createdAt: -1 });
orderSchema.index({ buyerId: 1, noteId: 1, status: 1 });
orderSchema.index({ noteId: 1, status: 1 });
orderSchema.index(
  { buyerId: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: "string" } } },
);
orderSchema.index({ activeCheckoutKey: 1 }, { unique: true, sparse: true });
orderSchema.index(
  { razorpayOrderId: 1 },
  { unique: true, partialFilterExpression: { razorpayOrderId: { $type: "string" } } },
);

export default mongoose.model("Order", orderSchema);
