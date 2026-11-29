import mongoose from "mongoose";
import User from "../features/auth/user.model.js";
import Note from "../features/notes/note.model.js";
import Order from "../features/orders/order.model.js";
import Payment from "../features/orders/payment.model.js";
import SupportTicket from "../features/support/support-ticket.model.js";

export default async function connectDB() {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is not configured");
  }

  await mongoose.connect(process.env.MONGO_URI, {
    minPoolSize: 2,
    maxPoolSize: 15,
    maxIdleTimeMS: 60_000,
    socketTimeoutMS: 30_000,
    serverSelectionTimeoutMS: 5000,
    autoIndex: process.env.NODE_ENV !== "production",
  });

  // The older app version created a unique seller index; drop it before
  // installing the current indexes.
  if (await User.collection.indexExists("single_seller_role")) {
    await User.collection.dropIndex("single_seller_role");
  }

  // Run legacy field/role migrations and index installation concurrently where independent.
  await Promise.all([
    // Older accounts predate roles and should retain normal buyer access.
    User.collection.updateMany(
      { role: { $exists: false } },
      { $set: { role: "buyer" } },
    ),
    // Preserve access for accounts that existed before email verification was added.
    User.collection.updateMany(
      { emailVerified: { $exists: false } },
      { $set: { emailVerified: true } },
    ),
    // Legacy fields already store INR paise; rename fields without changing values.
    Note.collection.updateMany(
      { pricePaise: { $exists: false }, priceCents: { $exists: true } },
      { $rename: { priceCents: "pricePaise" } },
    ),
    Order.collection.updateMany(
      { amountPaise: { $exists: false }, amountCents: { $exists: true } },
      { $rename: { amountCents: "amountPaise" } },
    ),
    Order.collection.updateMany(
      { originalAmountPaise: { $exists: false }, originalAmountCents: { $exists: true } },
      { $rename: { originalAmountCents: "originalAmountPaise" } },
    ),
    Payment.collection.updateMany(
      { amountPaise: { $exists: false }, amountCents: { $exists: true } },
      { $rename: { amountCents: "amountPaise" } },
    ),
    ...[User, Note, Order, Payment, SupportTicket].map((model) => model.createIndexes()),
  ]);
  console.log("Connected to the database");
}
