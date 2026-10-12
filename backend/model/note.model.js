import mongoose from "mongoose";

const noteSchema = new mongoose.Schema(
  {
    sellerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 120 },
    subject: { type: String, required: true, trim: true, maxlength: 80 },
    description: { type: String, trim: true, maxlength: 1000, default: "" },
    pricePaise: { type: Number, required: true, min: 0, max: 100000000 },
    promoCode: { type: String, trim: true, uppercase: true, maxlength: 32, default: null },
    discountPercent: { type: Number, min: 1, max: 100, default: null },
    cloudinaryPublicId: { type: String, default: null, select: false },
    cloudinaryAssetId: { type: String, default: null, select: false },
    fileSize: { type: Number, default: null },
    status: {
      type: String,
      enum: ["draft", "published"],
      default: "draft",
      required: true,
    },
  },
  { timestamps: true },
);

noteSchema.index({ sellerId: 1, createdAt: -1 });

export default mongoose.model("Note", noteSchema);
