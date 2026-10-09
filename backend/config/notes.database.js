import mongoose from "mongoose";
import User from "../model/user.model.js";
import Note from "../model/note.model.js";
import Order from "../model/order.model.js";
import Payment from "../model/payment.model.js";
import SupportTicket from "../model/support-ticket.model.js";

export default async function connectDB() {
  if (!process.env.MONGO_URI) {
    throw new Error("MONGO_URI is not configured");
  }

  await mongoose.connect(process.env.MONGO_URI);
  // Older accounts predate roles and should retain normal buyer access.
  await User.collection.updateMany(
    { role: { $exists: false } },
    { $set: { role: "buyer" } },
  );
  // Do not accept traffic unless the unique seller constraint is installed.
  await Promise.all(
    [User, Note, Order, Payment, SupportTicket].map((model) => model.createIndexes()),
  );
  console.log("Connected to the database");
}
