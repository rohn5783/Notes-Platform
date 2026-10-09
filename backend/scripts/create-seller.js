import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
import mongoose from "mongoose";
import User from "../model/user.model.js";
import connectDB from "../config/notes.database.js";

dotenv.config({ path: fileURLToPath(new URL("../.env", import.meta.url)) });

const username = process.env.SELLER_USERNAME?.trim() ?? "";
const email = process.env.SELLER_EMAIL?.trim().toLowerCase() ?? "";
const password = process.env.SELLER_PASSWORD ?? "";

try {
  if (!/^[a-zA-Z0-9_]{3,30}$/.test(username)) {
    throw new Error("SELLER_USERNAME must be 3-30 letters, numbers, or underscores.");
  }
  if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 254) {
    throw new Error("SELLER_EMAIL must be a valid email address.");
  }
  if (password.length < 12 || password.length > 128) {
    throw new Error("SELLER_PASSWORD must be between 12 and 128 characters.");
  }

  await connectDB();

  const existingSeller = await User.exists({ role: "seller" });
  if (existingSeller) {
    throw new Error("A seller account already exists. Provisioning stopped.");
  }

  const existingAccount = await User.exists({
    $or: [{ username }, { email }],
  });
  if (existingAccount) {
    throw new Error("That username or email already belongs to an account.");
  }

  await User.create({ username, email, password, role: "seller" });
  console.log(`Seller account created for ${email}.`);
} catch (error) {
  console.error("Seller provisioning failed:", error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
