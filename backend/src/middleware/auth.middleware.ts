import jwt from "jsonwebtoken";
import type { preHandlerHookHandler } from "fastify";
import User from "../features/auth/user.model.js";
import type { ApiRequest } from "../types/api.js";

export const authUser: preHandlerHookHandler = async (request, reply) => {
  const req = request as ApiRequest;
  const authorization = req.headers.authorization;
  const bearerToken = typeof authorization === "string"
    ? authorization.match(/^Bearer\s+(.+)$/i)?.[1]
    : undefined;
  const token = req.cookies?.token || bearerToken;

  if (!token) {
    return reply.code(401).send({ success: false, message: "Authentication is required." });
  }
  if (!process.env.JWT_SECRET) {
    return reply.code(500).send({ success: false, message: "Authentication is not configured." });
  }

  let payload: jwt.JwtPayload;
  try {
    const verified = jwt.verify(token, process.env.JWT_SECRET);
    if (typeof verified === "string" || !verified.userId) throw new Error("Invalid token payload");
    payload = verified;
  } catch {
    return reply.code(401).send({ success: false, message: "The authentication token is invalid or expired." });
  }

  try {
    const user = await User.findById(payload.userId).select("+tokenVersion");
    if (!user || (payload.tokenVersion ?? 0) !== user.tokenVersion) {
      return reply.code(401).send({ success: false, message: "The authentication token is invalid or expired." });
    }
    req.userId = user._id.toString();
    req.userRole = user.role ?? "buyer";
    req.emailVerified = user.emailVerified === true;
    req.user = { id: user._id.toString(), email: user.email, role: user.role ?? "buyer" };
  } catch (error) {
    console.error("Authentication check failed:", error instanceof Error ? error.message : error);
    return reply.code(503).send({ success: false, message: "Unable to verify the authentication token right now." });
  }
};

export const requireVerifiedEmail: preHandlerHookHandler = async (request, reply) => {
  if (!request.emailVerified) {
    return reply.code(403).send({
      success: false,
      code: "EMAIL_VERIFICATION_REQUIRED",
      message: "Verify your email address before using this feature.",
    });
  }
};

export function requireRole(...allowedRoles: Array<"buyer" | "seller">): preHandlerHookHandler {
  return async (request, reply) => {
    if (!request.userRole || !allowedRoles.includes(request.userRole)) {
      return reply.code(403).send({ success: false, message: "You do not have permission to access this resource." });
    }
  };
}
