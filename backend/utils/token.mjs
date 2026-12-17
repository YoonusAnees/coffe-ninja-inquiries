import { createHash } from "node:crypto";
import jwt from "jsonwebtoken";
import { redisClient } from "../config/db/redis.mjs";
import { env } from "../config/env.mjs";

const REVOKED_TOKEN_PREFIX = "revoked:jwt:";

const hashToken = (token) =>
    createHash("sha256").update(token).digest("hex");

export const signAuthToken = (userId) => {
    const payload = { id: userId };
    return jwt.sign(payload, env.JWT_SECRET, {
        algorithm: "HS256",
        expiresIn: env.ACCESS_TOKEN_TTL_SECONDS,
    });
};

export const verifyToken = (token) => {
    return jwt.verify(token, env.JWT_SECRET, {
        algorithms: ["HS256"],
    });
};

/** Store a revoked JWT hash in Redis until its natural expiration (`exp`). */
export const revokeToken = async (token) => {
    if (!token || !redisClient.isReady) return;

    try {
        const decoded = verifyToken(token);
        const nowSeconds = Math.floor(Date.now() / 1000);
        const remainingTtl =
            typeof decoded?.exp === "number"
                ? Math.max(1, decoded.exp - nowSeconds)
                : env.ACCESS_TOKEN_TTL_SECONDS;

        await redisClient.set(`${REVOKED_TOKEN_PREFIX}${hashToken(token)}`, "1", {
            EX: remainingTtl,
        });
    } catch {
        // Expired or invalid tokens do not need revocation storage.
    }
};

/** Check whether a JWT was explicitly revoked on logout. */
export const isTokenRevoked = async (token) => {
    if (!token || !redisClient.isReady) return false;

    try {
        const revoked = await redisClient.get(
            `${REVOKED_TOKEN_PREFIX}${hashToken(token)}`,
        );
        return revoked !== null;
    } catch (err) {
        console.error("Redis revocation check failed:", err.message);
        return false;
    }
};
