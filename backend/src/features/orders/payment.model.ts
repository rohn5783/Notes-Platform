import mongoose from "mongoose";

const paymentSchema = new mongoose.Schema(
  {
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    orderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Order",
      required: true,
    },
    buyerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      index: true,
      default: null,
    },
    amountPaise: { type: Number, required: true, min: 0 },
    paymentMethod: { type: String, trim: true, maxlength: 40, default: null },
    status: {
      type: String,
      enum: ["pending", "completed", "failed", "refunded"],
      required: true,
      index: true,
    },
    providerOrderId: { type: String, trim: true, maxlength: 80, select: false },
    providerReference: { type: String, trim: true, maxlength: 160, select: false },
  },
  { timestamps: true },
);

paymentSchema.index({ sellerId: 1, createdAt: -1 });
paymentSchema.index({ orderId: 1 });
paymentSchema.index(
  { providerOrderId: 1 },
  { unique: true, partialFilterExpression: { providerOrderId: { $type: "string" } } },
);
paymentSchema.index(
  { providerReference: 1 },
  { unique: true, partialFilterExpression: { providerReference: { $type: "string" } } },
);

export default mongoose.model("Payment", paymentSchema);
