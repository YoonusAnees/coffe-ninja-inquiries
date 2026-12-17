import { findAuthProfileById } from "../repositories/user.repository.mjs";
import AppError from "../utils/AppError.mjs";
import { getOrSetCache } from "../utils/cache.mjs";
import { isTokenRevoked, verifyToken } from "../utils/token.mjs";
import { tokenPayloadSchema } from "../utils/validation/auth.validation.mjs";

const AUTH_USER_TTL_SECONDS = 30;

export const getAuthUserCacheKey = (userId) => `auth:user:${userId}`;

/** Extract the JWT from the auth cookie or Authorization Bearer header. */
export const extractRequestToken = (req) => {
    const cookieToken = req.cookies?.token;
    if (typeof cookieToken === "string" && cookieToken.trim()) {
        return cookieToken.trim();
    }

    const authHeader = req.headers?.authorization;
    if (typeof authHeader === "string" && authHeader.startsWith("Bearer ")) {
        const bearerToken = authHeader.slice(7).trim();
        if (bearerToken) {
            return bearerToken;
        }
    }

    return null;
};

/** Verify a JWT string and load the active user profile (Redis cache-aside -> PostgreSQL). */
export const resolveUserFromToken = async (token) => {
    if (!token) {
        throw new AppError("Please sign in.", 401);
    }

    let decodedToken;
    try {
        decodedToken = verifyToken(token);
    } catch (error) {
        if (error.name === "TokenExpiredError") {
            throw new AppError("Your session expired. Please sign in again.", 401);
        }

        if (error.name === "JsonWebTokenError" || error.name === "NotBeforeError") {
            throw new AppError("Invalid session. Please sign in again.", 401);
        }

        throw error;
    }

    const payload = tokenPayloadSchema.safeParse(decodedToken);

    if (!payload.success) {
        throw new AppError("Invalid session. Please sign in again.", 401);
    }

    if (await isTokenRevoked(token)) {
        throw new AppError("Your session has ended. Please sign in again.", 401);
    }

    const user = await getOrSetCache(
        getAuthUserCacheKey(payload.data.id),
        AUTH_USER_TTL_SECONDS,
        () => findAuthProfileById(payload.data.id),
    );

    if (!user || !user.isActive) {
        throw new AppError("Your account is unavailable.", 401);
    }

    return {
        id: user.id,
        email: user.email,
        role: user.role,
        fullName: user.fullName,
    };
};

export const verifyUser = async (req, res, next) => {
    try {
        const token = extractRequestToken(req);
        req.user = await resolveUserFromToken(token);
        return next();
    } catch (error) {
        return next(error);
    }
};
