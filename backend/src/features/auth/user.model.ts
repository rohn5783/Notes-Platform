import crypto from "node:crypto";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";

export const BCRYPT_SALT_ROUNDS = 10;

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_MAXMEM = 32 * 1024 * 1024;

function scryptAsync(password: string, salt: Buffer, keyLength: number, options: crypto.ScryptOptions): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, keyLength, options, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const derivedKey = await scryptAsync(password, salt, SCRYPT_KEY_LENGTH, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: SCRYPT_MAXMEM,
  });
  return `$scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("base64url")}$${derivedKey.toString("base64url")}`;
}

export async function verifyPassword(
  candidatePassword: string,
  storedHash: string,
): Promise<{ valid: boolean; needsRehash: boolean }> {
  if (!candidatePassword || !storedHash) {
    return { valid: false, needsRehash: false };
  }

  if (storedHash.startsWith("$scrypt$")) {
    const parts = storedHash.split("$");
    if (parts.length !== 7) return { valid: false, needsRehash: false };

    const N = Number(parts[2]);
    const r = Number(parts[3]);
    const p = Number(parts[4]);
    if (!Number.isInteger(N) || !Number.isInteger(r) || !Number.isInteger(p) || N < 1024 || r < 1 || p < 1) {
      return { valid: false, needsRehash: false };
    }

    const salt = Buffer.from(parts[5], "base64url");
    const expected = Buffer.from(parts[6], "base64url");
    if (salt.length === 0 || expected.length === 0) {
      return { valid: false, needsRehash: false };
    }

    const derived = await scryptAsync(candidatePassword, salt, expected.length, {
      N,
      r,
      p,
      maxmem: Math.max(SCRYPT_MAXMEM, 128 * N * r * 2),
    });
    const valid = derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
    return { valid, needsRehash: false };
  }

  // Backwards-compatible verification for existing bcrypt hashes.
  const valid = await bcrypt.compare(candidatePassword, storedHash);
  return { valid, needsRehash: valid };
}

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: true,
      trim: true,

      unique: true,
      match: /^[a-zA-Z0-9_]+$/,
    },
    displayName: {
      type: String,
      trim: true,
      maxlength: 80,
      default: "",
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    // New password accounts must prove mailbox ownership before accessing the app.
    emailVerified: { type: Boolean, default: false, required: true, index: true },
    emailVerificationToken: { type: String, select: false, index: true },
    emailVerificationExpires: { type: Date, select: false },
    emailVerificationSentAt: { type: Date, select: false },
    googleId: {
      type: String,
      select: false,
    },
    password: {
      type: String,
      required: true,
      minlength: 8,
      maxlength: 128,
      select: false,
    },
    role: {
      type: String,
      enum: ["buyer", "seller"],
      default: "buyer",
      required: true,
    },
    resetPasswordToken: {
      type: String,
      select: false,
      index: true,
    },
    resetPasswordExpires: {
      type: Date,
      select: false,
    },
    tokenVersion: {
      type: Number,
      default: 0,
      select: false,
    },
  },
  { timestamps: true },
);

userSchema.index(
  { googleId: 1 },
  {
    unique: true,
    partialFilterExpression: { googleId: { $type: "string" } },
    name: "unique_google_id",
  },
);

userSchema.pre("save", async function () {
  if (this.isModified("password") && !this.password.startsWith("$scrypt$")) {
    this.password = await hashPassword(this.password);
  }
});

userSchema.methods.comparePassword = async function (candidatePassword: string) {
  const { valid } = await verifyPassword(candidatePassword, this.password);
  return valid;
};

const User = mongoose.model("User", userSchema);

export default User;
