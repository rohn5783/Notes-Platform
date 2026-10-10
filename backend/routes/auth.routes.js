import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import {
  forgotPassword,
  googleLogin,
  getMe,
  login,
  logout,
  register,
  resetPasswordHandler,
} from "../controllers/auth.controller.js";
import { authUser } from "../middleware/auth.middleware.js";

const authRouter = Router();
const createLimiter = (windowMs, limit, message) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    handler: (_req, res) => res.status(429).json({ success: false, message }),
  });

const registrationLimiter = createLimiter(
  15 * 60 * 1000,
  10,
  "Too many registration attempts. Try again later.",
);
const loginLimiter = createLimiter(
  15 * 60 * 1000,
  10,
  "Too many sign-in attempts. Try again later.",
);
const googleLoginLimiter = createLimiter(
  15 * 60 * 1000,
  20,
  "Too many Google sign-in attempts. Try again later.",
);
const forgotPasswordLimiter = createLimiter(
  15 * 60 * 1000,
  5,
  "Too many reset-link requests. Try again later.",
);
const resetPasswordLimiter = createLimiter(
  15 * 60 * 1000,
  10,
  "Too many password-reset attempts. Try again later.",
);

authRouter.post("/register", registrationLimiter, register);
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

