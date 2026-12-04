import jwt from "jsonwebtoken";
import type { preHandlerHookHandler } from "fastify";
import User from "../features/auth/user.model.js";
import { deleteCacheKey, getCachedJson, setCachedJson } from "../config/valkey.js";
import type { ApiRequest } from "../types/api.js";

const USER_AUTH_CACHE_TTL_SECONDS = 60;

type CachedAuthUser = {
  id: string;
  username?: string;
  displayName?: string;
  email: string;
  role: "buyer" | "seller";
  emailVerified: boolean;
  tokenVersion: number;
};

export function userAuthCacheKey(userId: string) {
  return `auth:user:${userId}`;
}

export async function cacheUserAuthSnapshot(user: any): Promise<void> {
  if (!user?._id && !user?.id) return;
  const id = String(user._id ?? user.id);
  const snapshot: CachedAuthUser = {
    id,
    username: user.username,
    displayName: user.displayName || user.username,
    email: user.email,
    role: user.role ?? "buyer",
    emailVerified: user.emailVerified === true,
    tokenVersion: user.tokenVersion ?? 0,
  };
  await setCachedJson(userAuthCacheKey(id), snapshot, USER_AUTH_CACHE_TTL_SECONDS);
}

export async function invalidateUserAuthCache(userId: string | undefined | null): Promise<void> {
  if (!userId) return;
  await deleteCacheKey(userAuthCacheKey(String(userId)));
}

function applyAuthUserToRequest(req: ApiRequest, user: CachedAuthUser) {
  req.userId = user.id;
  req.userRole = user.role;
  req.emailVerified = user.emailVerified;
  req.user = {
    id: user.id,
    email: user.email,
    role: user.role,
    ...(user.username ? { username: user.username } : {}),
    ...(user.displayName ? { displayName: user.displayName } : {}),
  };
}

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

  const tokenVersion = typeof payload.tokenVersion === "number" ? payload.tokenVersion : 0;

  try {
    const cached = await getCachedJson<CachedAuthUser>(userAuthCacheKey(String(payload.userId)));
    if (cached) {
      if (tokenVersion < (cached.tokenVersion ?? 0)) {
        return reply.code(401).send({ success: false, message: "The authentication token is invalid or expired." });
      }
      if (tokenVersion === (cached.tokenVersion ?? 0)) {
        applyAuthUserToRequest(req, cached);
        return;
      }
      // If tokenVersion > cached.tokenVersion, fall through to MongoDB to refresh stale cache.
    }

    const userQuery = User.findById(payload.userId).select(
      "_id username displayName email role emailVerified tokenVersion",
    );
    const user: any = typeof (userQuery as any)?.lean === "function"
      ? await (userQuery as any).lean()
      : await userQuery;

    if (!user || tokenVersion !== (user.tokenVersion ?? 0)) {
      return reply.code(401).send({ success: false, message: "The authentication token is invalid or expired." });
    }

    const snapshot: CachedAuthUser = {
      id: user._id.toString(),
      username: user.username,
      displayName: user.displayName || user.username,
      email: user.email,
      role: user.role ?? "buyer",
      emailVerified: user.emailVerified === true,
      tokenVersion: user.tokenVersion ?? 0,
    };
    applyAuthUserToRequest(req, snapshot);
    void setCachedJson(userAuthCacheKey(snapshot.id), snapshot, USER_AUTH_CACHE_TTL_SECONDS);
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
