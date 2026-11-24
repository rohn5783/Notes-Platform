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
    maxPoolSize: 10,
    serverSelectionTimeoutMS: 5000,
  });
  // Older accounts predate roles and should retain normal buyer access.
  await User.collection.updateMany(
    { role: { $exists: false } },
    { $set: { role: "buyer" } },
  );
  // Legacy fields already store INR paise; rename fields without changing values.
  await Promise.all([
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
  ]);
  // Preserve access for accounts that existed before email verification was added.
  // New Mongoose-created accounts use the schema's false default.
  await User.collection.updateMany(
    { emailVerified: { $exists: false } },
    { $set: { emailVerified: true } },
  );

  // The older app version created a unique seller index; remove it so the current
  // multi-seller configuration can be applied without the stale database lock.
  if (await User.collection.indexExists("single_seller_role")) {
    await User.collection.dropIndex("single_seller_role");
  }

  await Promise.all(
    [User, Note, Order, Payment, SupportTicket].map((model) => model.createIndexes()),
  );
  console.log("Connected to the database");
}
