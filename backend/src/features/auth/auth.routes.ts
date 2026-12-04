import type { FastifyInstance } from "fastify";
import {
  forgotPassword, googleLogin, getMe, login, logout, register,
  resetPasswordHandler, resendVerification, verifyEmail,
} from "./auth.controller.js";
import { authUser } from "../../middleware/auth.middleware.js";
import { createApiRateLimit } from "../../middleware/valkey-rate-limit.js";

const rateLimit = (namespace: string, windowMs: number, limit: number, message: string) =>
  createApiRateLimit(namespace, { windowMs, limit, message });

export default async function authRoutes(app: FastifyInstance) {
  app.post("/register", { config: rateLimit("auth-register", 15 * 60_000, 10, "Too many registration attempts. Try again later.") }, register);
  app.post("/verify-email", { config: rateLimit("auth-email-verification", 15 * 60_000, 5, "Too many verification requests. Try again later.") }, verifyEmail);
  app.post("/resend-verification", { config: rateLimit("auth-email-verification", 15 * 60_000, 5, "Too many verification requests. Try again later.") }, resendVerification);
  app.post("/login", { config: rateLimit("auth-login", 15 * 60_000, 10, "Too many sign-in attempts. Try again later.") }, login);
  app.post("/google", { config: rateLimit("auth-google", 15 * 60_000, 20, "Too many Google sign-in attempts. Try again later.") }, googleLogin);
  app.post("/logout", logout);
  app.get("/me", { preHandler: authUser }, getMe);
  app.post("/forgot-password", { config: rateLimit("auth-forgot-password", 15 * 60_000, 5, "Too many reset-link requests. Try again later.") }, forgotPassword);
  app.post("/reset-password", { config: rateLimit("auth-reset-password", 15 * 60_000, 10, "Too many password-reset attempts. Try again later.") }, resetPasswordHandler);
}
