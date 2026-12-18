import { getHeader, type ApiRequest, type ApiReply } from "../../types/api.js";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import { performance } from "node:perf_hooks";
import mongoose from "mongoose";
import { OAuth2Client } from "google-auth-library";
import User, { hashPassword, verifyPassword } from "./user.model.js";
import { sendMail, sendVerificationMail } from "../../config/mailer.js";
import { cacheUserAuthSnapshot, invalidateUserAuthCache } from "../../middleware/auth.middleware.js";

const tokenLifetime = "1d";
const verificationLifetimeMs = 30 * 60 * 1000;
const verificationCooldownMs = 60 * 1000;
const cookieOptions = () => ({
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
});

let cachedOAuthClient: OAuth2Client | null = null;
let cachedOAuthClientId = "";

function getGoogleOAuthClient(clientId: string) {
  if (!cachedOAuthClient || cachedOAuthClientId !== clientId) {
    cachedOAuthClient = new OAuth2Client(clientId);
    cachedOAuthClientId = clientId;
  }
  return cachedOAuthClient;
}

let cachedSellerEmailsRaw: string | undefined;
let cachedSellerEmails: string[] = [];

async function resolveLeanQuery<T = any>(query: any): Promise<T> {
  return typeof query?.lean === "function" ? await query.lean() : await query;
}

function createToken(user, onSigned) {
  if (!process.env.JWT_SECRET) {
    throw new Error("JWT_SECRET is not configured");
  }

  const startedAt = performance.now();
  const token = jwt.sign(
    { userId: user._id.toString(), tokenVersion: user.tokenVersion ?? 0 },
    process.env.JWT_SECRET,
    { expiresIn: tokenLifetime },
  );
  onSigned?.(performance.now() - startedAt);
  return token;
}

function publicUser(user) {
  return {
    id: user._id,
    username: user.username,
    displayName: user.displayName || user.username,
    email: user.email,
    role: user.role ?? "buyer",
    emailVerified: user.emailVerified === true,
  };
}

export function createVerificationToken() {
  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
  return { token, tokenHash };
}

function verificationLink(token) {
  const baseUrl = process.env.VERIFICATION_BASE_URL || process.env.APP_URL ||
    (process.env.NODE_ENV === "production" ? "" : "http://localhost:5173");
  const base = new URL(baseUrl);
  if (base.username || base.password || (process.env.NODE_ENV === "production" && base.protocol !== "https:")) {
    throw new Error("VERIFICATION_BASE_URL must be a valid HTTPS application URL.");
  }
  const link = new URL("/verify-email", base.origin);
  link.hash = `token=${token}`;
  return link.toString();
}

async function sendIssuedVerificationEmail(user, token: string, tokenHash: string) {
  try {
    await sendVerificationMail({
      to: user.email,
      username: user.username,
      verificationUrl: verificationLink(token),
    });
    return true;
  } catch (error) {
    await User.updateOne(
      { _id: user._id, emailVerificationToken: tokenHash },
      { $unset: { emailVerificationToken: 1, emailVerificationExpires: 1, emailVerificationSentAt: 1 } },
    );
    console.error("Email-verification delivery failed:", error.message);
    return false;
  }
}

async function issueVerificationEmail(user) {
  const { token, tokenHash } = createVerificationToken();
  user.emailVerified = false;
  user.emailVerificationToken = tokenHash;
  user.emailVerificationExpires = new Date(Date.now() + verificationLifetimeMs);
  user.emailVerificationSentAt = new Date();
  await user.save();
  return sendIssuedVerificationEmail(user, token, tokenHash);
}

function getConfiguredSellerEmails() {
  const raw = process.env.SELLER_EMAIL ?? "";
  if (raw === cachedSellerEmailsRaw) return cachedSellerEmails;

  if (!raw.trim()) {
    cachedSellerEmailsRaw = raw;
    cachedSellerEmails = [];
    return cachedSellerEmails;
  }

  const candidates = [];

  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      candidates.push(...parsed);
    } else if (typeof parsed === "string") {
      candidates.push(parsed);
    }
  } catch {
    // Fallback below for comma-delimited strings.
  }

  if (candidates.length === 0) {
    candidates.push(raw);
  }

  cachedSellerEmails = candidates
    .flatMap((value) => String(value).split(","))
    .map((value) => value.replace(/^\[|\]|['"]/g, "").trim().toLowerCase())
    .filter(Boolean);
  cachedSellerEmailsRaw = raw;
  return cachedSellerEmails;
}

function isConfiguredSellerEmail(email) {
  const normalizedEmail = String(email ?? "").trim().toLowerCase();
  if (!normalizedEmail) return false;

  const configuredEmails = getConfiguredSellerEmails();
  return configuredEmails.includes(normalizedEmail);
}

async function promoteConfiguredSeller(user, email) {
  if (!isConfiguredSellerEmail(email) || user.role === "seller") return;

  user.role = "seller";
  await user.save();
}

function isMobileClient(req: ApiRequest) {
  return getHeader(req, "x-client-type")?.trim().toLowerCase() === "mobile";
}

function startSessionForRequest(
  req: ApiRequest,
  user,
  res: ApiReply,
  onTokenSigned = undefined,
) {
  return startSession(user, res, onTokenSigned, isMobileClient(req));
}

function startSession(user, res, onTokenSigned = undefined, includeBearerToken = false) {
  const token = createToken(user, onTokenSigned);
  res.setCookie("token", token, {
    ...cookieOptions(),
    maxAge: 24 * 60 * 60 * 1000,
  });

  // Keep the credential only in the httpOnly cookie; never expose it to JS.
  return includeBearerToken
    ? { user: publicUser(user), token }
    : { user: publicUser(user) };
}

function hasJwtSecret(res) {
  if (process.env.JWT_SECRET) return true;

  res.code(503).send({
    success: false,
    message:
      "Authentication is not configured. Set JWT_SECRET before using auth endpoints.",
  });
  return false;
}

export async function register(req: ApiRequest, res: ApiReply) {
  if (!hasJwtSecret(res)) return;

  const username =
    typeof req.body.username === "string" ? req.body.username.trim() : "";
  const email =
    typeof req.body.email === "string"
      ? req.body.email.trim().toLowerCase()
      : "";
  const password =
    typeof req.body.password === "string" ? req.body.password : "";
  const requestedRole = req.body.role ?? "buyer";
  if (requestedRole !== "buyer" && requestedRole !== "seller") {
    return res.code(400).send({
      success: false,
      message: "Choose a valid account type.",
    });
  }

  if (requestedRole === "seller") {
    return res.code(403).send({
      success: false,
      message:
        "Seller accounts can only be created by signing up with the configured Google account.",
    });
  }

  if (!/^[a-zA-Z0-9_]{3,30}$/.test(username)) {
    return res.code(400).send({
      success: false,
      message:
        "Username must be 3-30 characters using letters, numbers, or underscores.",
    });
  }
  if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 254) {
    return res
      .status(400)
      .send({ success: false, message: "Enter a valid email address." });
  }
  if (password.length < 8 || password.length > 128) {
    return res.code(400).send({
      success: false,
      message: "Password must be between 8 and 128 characters.",
    });
  }
  try {
    if (requestedRole === "seller" && (await User.exists({ role: "seller" }))) {
      return res.code(409).send({
        success: false,
        message: "A seller account has already been created.",
      });
    }

    const existingQuery = User.findOne({
      $or: [{ username }, { email }],
    });
    const existingUser = await resolveLeanQuery(
      typeof (existingQuery as any)?.select === "function"
        ? (existingQuery as any).select("_id")
        : existingQuery,
    );
    if (existingUser) {
      return res.code(409).send({
        success: false,
        message: "User already registered.",
      });
    }

    const { token, tokenHash } = createVerificationToken();
    const user = await User.create({
      username,
      email,
      password,
      role: requestedRole,
      emailVerified: false,
      emailVerificationToken: tokenHash,
      emailVerificationExpires: new Date(Date.now() + verificationLifetimeMs),
      emailVerificationSentAt: new Date(),
    });
    const verificationEmailSent = await sendIssuedVerificationEmail(user, token, tokenHash);
    return res.code(201).send({
      success: true,
      code: "EMAIL_VERIFICATION_REQUIRED",
      message: verificationEmailSent
        ? "Account created. Check your email to verify your address before signing in."
        : "Account created, but the verification email could not be sent. Use resend verification after email is configured.",
      verificationEmailSent,
      user: publicUser(user),
    });
  } catch (error) {
    if (error?.code === 11000) {
      if (error.keyPattern?.role) {
        return res.code(409).send({
          success: false,
          message: "A seller account has already been created.",
        });
      }
      return res.code(409).send({
        success: false,
        message: "User already registered.",
      });
    }
    if (error?.name === "ValidationError") {
      return res
        .status(400)
        .send({ success: false, message: "The account details are invalid." });
    }
    console.error("Registration failed:", error);
    return res
      .status(500)
      .send({ success: false, message: "Unable to create account." });
  }
}

export async function login(req: ApiRequest, res: ApiReply) {
  if (!hasJwtSecret(res)) return;

  const email =
    typeof req.body.email === "string"
      ? req.body.email.trim().toLowerCase()
      : "";
  const password =
    typeof req.body.password === "string" ? req.body.password : "";

  if (!email || !password) {
    return res
      .status(400)
      .send({ success: false, message: "Email and password are required." });
  }

  const timings = { dbQueryMs: null, bcryptCompareMs: null, jwtSignMs: null };
  const logTimings = () => {
    console.info(JSON.stringify({ event: "auth_login_timing", ...timings }));
  };

  try {
    const queryStartedAt = performance.now();
    const user = await User.findOne({ email })
      .select("_id username displayName email role emailVerified password tokenVersion")
      .lean();
    timings.dbQueryMs = Number((performance.now() - queryStartedAt).toFixed(2));
    if (!user) {
      logTimings();
      return res
        .status(401)
        .send({ success: false, message: "Invalid email or password." });
    }

    const compareStartedAt = performance.now();
    const { valid: passwordMatches, needsRehash } = await verifyPassword(password, user.password);
    timings.bcryptCompareMs = Number((performance.now() - compareStartedAt).toFixed(2));
    if (!passwordMatches) {
      logTimings();
      return res
        .status(401)
        .send({ success: false, message: "Invalid email or password." });
    }

    if (user.emailVerified !== true) {
      logTimings();
      return res.code(403).send({
        success: false,
        code: "EMAIL_VERIFICATION_REQUIRED",
        message: "Verify your email address before signing in.",
      });
    }

    if (needsRehash && mongoose.connection.readyState === 1) {
      // Transparently upgrade legacy bcrypt hashes to non-blocking scrypt in the background.
      void hashPassword(password)
        .then((upgradedHash) =>
          User.updateOne(
            { _id: user._id, password: user.password },
            { $set: { password: upgradedHash } },
          ),
        )
        .catch(() => {});
    }

    const session = startSessionForRequest(req, user, res, (durationMs) => {
      timings.jwtSignMs = Number(durationMs.toFixed(2));
    });
    void cacheUserAuthSnapshot(user);
    logTimings();
    return res.code(200).send({
      success: true,
      message: "Login successful.",
      ...session,
    });
  } catch (error) {
    logTimings();
    console.error("Login failed:", error);
    return res
      .status(500)
      .send({ success: false, message: "Unable to log in." });
  }
}

export async function googleLogin(req: ApiRequest, res: ApiReply) {
  if (!hasJwtSecret(res)) return;

  const audiences = [
    process.env.GOOGLE_WEB_CLIENT_ID,
    process.env.GOOGLE_MOBILE_CLIENT_ID,
  ].filter((id): id is string => Boolean(id));
  if (audiences.length === 0) {
    return res.code(503).send({
      success: false,
      message: "Google sign-in is not configured.",
    });
  }

  const credential =
    typeof req.body.credential === "string" ? req.body.credential : "";
  if (!credential || credential.length > 8192) {
    return res.code(400).send({
      success: false,
      message: "A valid Google credential is required.",
    });
  }

  let verifiedGoogleId = "";
  let verifiedEmail = "";
  try {
    const ticket = await getGoogleOAuthClient(audiences[0]).verifyIdToken({
      idToken: credential,
      audience: audiences,
    });
    const profile = ticket.getPayload();
    const googleId = profile?.sub;
    const email = profile?.email?.trim().toLowerCase();

    if (
      !googleId ||
      !email ||
      email.length > 254 ||
      !/^\S+@\S+\.\S+$/.test(email) ||
      profile.email_verified !== true
    ) {
      return res.code(401).send({
        success: false,
        message: "Google could not verify this account.",
      });
    }
    verifiedGoogleId = googleId;
    verifiedEmail = email;

    const candidates = await User.find({
      $or: [{ googleId }, { email }],
    })
      .select("+googleId +tokenVersion")
      .limit(2);

    let user = candidates.find((entry) => entry.googleId === googleId) ?? null;
    if (!user) {
      user = candidates.find((entry) => entry.email === email) ?? null;
    }

    let needsSave = false;
    if (user) {
      if (user.googleId && user.googleId !== googleId) {
        return res.code(409).send({
          success: false,
          message: "This email is linked to a different Google account.",
        });
      }
      if (!user.googleId) {
        user.googleId = googleId;
        needsSave = true;
      }
    } else {
      const localPart = email.split("@")[0];
      const baseUsername = localPart
        .replace(/[^a-zA-Z0-9_]/g, "_")
        .replace(/^_+|_+$/g, "")
        .slice(0, 17) || "google_user";
      const username = `${baseUsername}_${crypto.randomBytes(5).toString("hex")}`;

      user = await User.create({
        username,
        displayName: (profile.name || "").slice(0, 80),
        email,
        // The required password is random and never disclosed or used for Google accounts.
        password: crypto.randomBytes(48).toString("base64url"),
        googleId,
        emailVerified: true,
        role: isConfiguredSellerEmail(email) ? "seller" : "buyer",
      });
      user.tokenVersion = 0;
    }

    // Google ID tokens are accepted only after verifyIdToken, and the provider
    // payload above explicitly required email_verified === true.
    if (user.emailVerified !== true) {
      user.emailVerified = true;
      user.emailVerificationToken = undefined;
      user.emailVerificationExpires = undefined;
      user.emailVerificationSentAt = undefined;
      needsSave = true;
    }

    if (isConfiguredSellerEmail(email) && user.role !== "seller") {
      user.role = "seller";
      needsSave = true;
    }

    if (needsSave) {
      await user.save();
    }

    void cacheUserAuthSnapshot(user);

    return res.code(200).send({
      success: true,
      message: "Google sign-in successful.",
      ...startSessionForRequest(req, user, res),
    });
  } catch (error) {
    if (error?.code === "SELLER_EXISTS") {
      return res.code(409).send({
        success: false,
        message: error.message,
      });
    }
    if (error?.code === 11000) {
      // A simultaneous sign-in may have created or linked this same identity.
      try {
        const user = await User.findOne({
          $or: [{ googleId: verifiedGoogleId }, { email: verifiedEmail }],
        }).select("+googleId +tokenVersion");
        if (user) {
          if (user.googleId && user.googleId !== verifiedGoogleId) {
            return res.code(409).send({
              success: false,
              message: "This email is linked to a different Google account.",
            });
          }
          if (!user.googleId) {
            user.googleId = verifiedGoogleId;
            await user.save();
          }
          try {
            await promoteConfiguredSeller(user, verifiedEmail);
          } catch (promotionError) {
            if (promotionError?.code === "SELLER_EXISTS") {
              return res.code(409).send({
                success: false,
                message: promotionError.message,
              });
            }
            throw promotionError;
          }
          void cacheUserAuthSnapshot(user);
          return res.code(200).send({
            success: true,
            message: "Google sign-in successful.",
            ...startSessionForRequest(req, user, res),
          });
        }
      } catch {
        // Fall through to the generic conflict response.
      }
      return res.code(409).send({
        success: false,
        message: "This Google account could not be linked. Please try again.",
      });
    }
    console.error("Google sign-in failed:", error?.message);
    return res.code(401).send({
      success: false,
      message: "Unable to verify Google sign-in. Please try again.",
    });
  }
}

export function logout(req: ApiRequest, res: ApiReply) {
  res.clearCookie("token", cookieOptions());
  return res.code(200).send({ success: true, message: "Logout successful." });
}

export async function getMe(req: ApiRequest, res: ApiReply) {
  try {
    if (req.user?.username) {
      return res.code(200).send({
        success: true,
        user: {
          id: req.user.id,
          username: req.user.username,
          displayName: req.user.displayName || req.user.username,
          email: req.user.email,
          role: req.user.role,
          emailVerified: req.emailVerified === true,
        },
      });
    }

    const user = await resolveLeanQuery(User.findById(req.userId));
    if (!user) {
      res.clearCookie("token", cookieOptions());
      return res
        .status(401)
        .send({ success: false, message: "User account no longer exists." });
    }

    return res.code(200).send({ success: true, user: publicUser(user) });
  } catch (error) {
    console.error("Fetching current user failed:", error);
    return res
      .status(500)
      .send({ success: false, message: "Unable to fetch account." });
  }
}

export async function verifyEmail(req: ApiRequest, res: ApiReply) {
  const { token } = req.body || {};
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/i.test(token)) {
    return res.code(400).send({ success: false, message: "The verification link is invalid or has expired." });
  }
  try {
    const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
    const user = await User.findOneAndUpdate(
      { emailVerificationToken: tokenHash, emailVerificationExpires: { $gt: new Date() }, emailVerified: false },
      { $set: { emailVerified: true }, $unset: { emailVerificationToken: 1, emailVerificationExpires: 1, emailVerificationSentAt: 1 } },
      { new: true },
    );
    if (!user) {
      return res.code(400).send({ success: false, message: "The verification link is invalid, expired, or already used." });
    }
    void invalidateUserAuthCache(user._id?.toString());
    return res.send({ success: true, message: "Email verified. You can now sign in." });
  } catch (error) {
    console.error("Email verification failed:", error.message);
    return res.code(500).send({ success: false, message: "Unable to verify this email right now." });
  }
}

export async function resendVerification(req: ApiRequest, res: ApiReply) {
  const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
  if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 254) {
    return res.code(400).send({ success: false, message: "Enter a valid email address." });
  }
  try {
    const user = await User.findOne({ email }).select("+emailVerificationSentAt");
    if (user && user.emailVerified !== true) {
      const lastSentAt = user.emailVerificationSentAt?.getTime?.() ?? 0;
      if (Date.now() - lastSentAt >= verificationCooldownMs) {
        await issueVerificationEmail(user);
      }
    }
  } catch (error) {
    console.error("Verification resend failed:", error.message);
  }
  return res.code(202).send({
    success: true,
    message: "If an unverified account exists for that email, a verification link will be sent when delivery is available.",
  });
}

export async function forgotPassword(req: ApiRequest, res: ApiReply) {
  const email =
    typeof req.body.email === "string"
      ? req.body.email.trim().toLowerCase()
      : "";

  if (!/^\S+@\S+\.\S+$/.test(email) || email.length > 254) {
    return res
      .status(400)
      .send({ success: false, message: "Enter a valid email address." });
  }

  const genericResponse = () =>
    res.code(202).send({
      success: true,
      message:
        "If an account exists for that email address, you will receive a password reset link.",
    });

  try {
    const rawToken = crypto.randomBytes(32).toString("hex");
    const hashedToken = crypto
      .createHash("sha256")
      .update(rawToken)
      .digest("hex");

    const user = await User.findOneAndUpdate(
      { email },
      {
        $set: {
          resetPasswordToken: hashedToken,
          resetPasswordExpires: new Date(Date.now() + 15 * 60 * 1000),
        },
      },
      { projection: "_id username email" },
    ).lean();
    if (!user) return genericResponse();

    try {
      const configuredAppUrl =
        process.env.APP_URL ||
        (process.env.NODE_ENV === "production" ? "" : "http://localhost:5173");
      const appUrl = new URL(configuredAppUrl);
      if (
        appUrl.username ||
        appUrl.password ||
        (process.env.NODE_ENV === "production" && appUrl.protocol !== "https:")
      ) {
        throw new Error("APP_URL must be a valid HTTPS application URL.");
      }

      const resetUrl = new URL("/reset-password", appUrl.origin);
      resetUrl.hash = `token=${rawToken}`;
      await sendMail({
        to: email,
        username: user.username,
        resetUrl: resetUrl.toString(),
      });
    } catch (mailError) {
      await User.updateOne(
        { _id: user._id, resetPasswordToken: hashedToken },
        { $unset: { resetPasswordToken: 1, resetPasswordExpires: 1 } },
      );
      console.error("Password-reset email delivery failed:", mailError.message);
    }

    return genericResponse();
  } catch (error) {
    console.error("Forgot-password request failed:", error.message);
    return genericResponse();
  }
}
export async function resetPasswordHandler(req: ApiRequest, res: ApiReply) {
  const { token } = req.body;
  const password =
    typeof req.body.password === "string" ? req.body.password : "";

  if (typeof token !== "string" || !/^[a-f0-9]{64}$/i.test(token)) {
    return res.code(400).send({
      success: false,
      message: "The reset token is invalid or has expired.",
    });
  }

  if (password.length < 8 || password.length > 128) {
    return res.code(400).send({
      success: false,
      message: "Password must be between 8 and 128 characters.",
    });
  }

  try {
    const hashedToken = crypto
      .createHash("sha256")
      .update(token)
      .digest("hex");

    const passwordHash = await hashPassword(password);
    const updatedUser = await User.findOneAndUpdate(
      {
        resetPasswordToken: hashedToken,
        resetPasswordExpires: { $gt: new Date() },
      },
      {
        $set: { password: passwordHash },
        $unset: { resetPasswordToken: 1, resetPasswordExpires: 1 },
        $inc: { tokenVersion: 1 },
      },
      { new: true, projection: "_id" },
    ).lean();

    if (!updatedUser) {
      return res.code(400).send({
        success: false,
        message: "The reset token is invalid or has expired.",
      });
    }

    void invalidateUserAuthCache(updatedUser._id.toString());

    return res
      .status(200)
      .send({ success: true, message: "Password has been reset successfully." });
  } catch (error) {
    console.error("Reset-password failed:", error.message);
    return res
      .status(500)
      .send({ success: false, message: "Unable to reset password." });
  }
}
