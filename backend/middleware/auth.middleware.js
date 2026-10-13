import jwt from "jsonwebtoken";
import User from "../model/user.model.js";

export async function authUser(req, res, next) {
  const authorization = req.get("authorization");
  const bearerToken = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  const token = req.cookies?.token || bearerToken;

  if (!token) {
    return res.status(401).json({
      success: false,
      message: "Authentication is required.",
    });
  }

  if (!process.env.JWT_SECRET) {
    return res.status(500).json({
      success: false,
      message: "Authentication is not configured.",
    });
  }

  let payload;
  try {
    payload = jwt.verify(token, process.env.JWT_SECRET);
    if (typeof payload === "string" || !payload.userId) {
      throw new Error("Invalid token payload");
    }
  } catch {
    return res.status(401).json({
      success: false,
      message: "The authentication token is invalid or expired.",
    });
  }

  try {
    const user = await User.findById(payload.userId).select("+tokenVersion");
    if (!user || (payload.tokenVersion ?? 0) !== user.tokenVersion) {
      return res.status(401).json({
        success: false,
        message: "The authentication token is invalid or expired.",
      });
    }

    req.userId = user._id.toString();
    req.userRole = user.role ?? "buyer";
    req.emailVerified = user.emailVerified === true;
    req.user = {
      id: user._id.toString(),
      email: user.email,
      role: user.role ?? "buyer",
    };
    return next();
  } catch (error) {
    console.error("Authentication check failed:", error.message);
    return res.status(503).json({
      success: false,
      message: "Unable to verify the authentication token right now.",
    });
  }
}

export function requireVerifiedEmail(req, res, next) {
  if (!req.emailVerified) {
    return res.status(403).json({
      success: false,
      code: "EMAIL_VERIFICATION_REQUIRED",
      message: "Verify your email address before using this feature.",
    });
  }
  return next();
}

export function requireRole(...allowedRoles) {
  return function roleGuard(req, res, next) {
    if (!req.userRole || !allowedRoles.includes(req.userRole)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to access this resource.",
      });
    }
    return next();
  };
}
