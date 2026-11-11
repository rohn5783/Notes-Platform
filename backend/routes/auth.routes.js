import { Router } from "express";
import { ipKeyGenerator } from "express-rate-limit";
import { createApiRateLimit } from "../middleware/redis-rate-limit.js";
import {
  forgotPassword,
  googleLogin,
  getMe,
  login,
  logout,
  register,
  resetPasswordHandler,
  resendVerification,
  verifyEmail,
} from "../controllers/auth.controller.js";
import { authUser } from "../middleware/auth.middleware.js";

const authRouter = Router();
const createLimiter = (namespace, windowMs, limit, message) =>
  createApiRateLimit(namespace, {
    windowMs,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: (req) => ipKeyGenerator(req.ip ?? req.socket?.remoteAddress ?? "unknown"),
    handler: (_req, res) => res.status(429).json({ success: false, message }),
  });

const registrationLimiter = createLimiter(
  "auth-register",
  15 * 60 * 1000,
  10,
  "Too many registration attempts. Try again later.",
);
const loginLimiter = createLimiter(
  "auth-login",
  15 * 60 * 1000,
  10,
  "Too many sign-in attempts. Try again later.",
);
const googleLoginLimiter = createLimiter(
  "auth-google",
  15 * 60 * 1000,
  20,
  "Too many Google sign-in attempts. Try again later.",
);
const forgotPasswordLimiter = createLimiter(
  "auth-forgot-password",
  15 * 60 * 1000,
  5,
  "Too many reset-link requests. Try again later.",
);
const resetPasswordLimiter = createLimiter(
  "auth-reset-password",
  15 * 60 * 1000,
  10,
  "Too many password-reset attempts. Try again later.",
);
const verificationLimiter = createLimiter(
  "auth-email-verification",
  15 * 60 * 1000,
  5,
  "Too many verification requests. Try again later.",
);

authRouter.post("/register", registrationLimiter, register);
authRouter.post("/verify-email", verificationLimiter, verifyEmail);
authRouter.post("/resend-verification", verificationLimiter, resendVerification);
authRouter.post("/login", loginLimiter, login);
authRouter.post("/google", googleLoginLimiter, googleLogin);
authRouter.post("/logout", logout);
authRouter.get("/me", authUser, getMe);
authRouter.post("/forgot-password", forgotPasswordLimiter, forgotPassword);
authRouter.post(
  "/reset-password",
  resetPasswordLimiter,
  resetPasswordHandler,
);

export default authRouter;

