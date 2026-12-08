import rateLimit, { MemoryStore } from "express-rate-limit";
import { redisClient } from "../config/db/redis.mjs";

const minute = 60 * 1000;

const createFailOpenRedisStore = (prefix, windowMs) => {
    const memoryFallback = new MemoryStore();
    const windowSeconds = Math.ceil(windowMs / 1000);

    return {
        init(options) {
            memoryFallback.init(options);
        },

        async increment(key) {
            if (!redisClient.isReady) {
                return memoryFallback.increment(key);
            }

            try {
                const redisKey = `${prefix}:${key}`;
                const [totalHits, ttl] = await redisClient
                    .multi()
                    .incr(redisKey)
                    .ttl(redisKey)
                    .exec();

                if (Number(ttl) < 0) {
                    await redisClient.expire(redisKey, windowSeconds);
                }

                const remainingSeconds = Number(ttl) > 0 ? Number(ttl) : windowSeconds;

                return {
                    totalHits: Number(totalHits),
                    resetTime: new Date(Date.now() + remainingSeconds * 1000),
                };
            } catch (err) {
                console.error(`RateLimiter Redis fallback (${prefix}):`, err.message);
                return memoryFallback.increment(key);
            }
        },

        async decrement(key) {
            if (!redisClient.isReady) {
                return memoryFallback.decrement(key);
            }
            try {
                const redisKey = `${prefix}:${key}`;
                const exists = await redisClient.exists(redisKey);
                if (exists) {
                    await redisClient.decr(redisKey);
                }
            } catch {
                await memoryFallback.decrement(key);
            }
        },

        async resetKey(key) {
            if (!redisClient.isReady) {
                return memoryFallback.resetKey(key);
            }
            try {
                await redisClient.del(`${prefix}:${key}`);
            } catch {
                await memoryFallback.resetKey(key);
            }
        },

        shutdown() {
            memoryFallback.shutdown?.();
        },
    };
};

const API_WINDOW_MS = 5 * minute;
export const apiLimiter = rateLimit({
    windowMs: API_WINDOW_MS,
    limit: 300,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    store: createFailOpenRedisStore("rl:api", API_WINDOW_MS),
    message: {
        success: false,
        message: "Too many requests. Please try again in a few minutes.",
    },
});

const LOGIN_WINDOW_MS = 5 * minute;
export const loginLimiter = rateLimit({
    windowMs: LOGIN_WINDOW_MS,
    limit: 30,
    skipSuccessfulRequests: true,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    store: createFailOpenRedisStore("rl:login", LOGIN_WINDOW_MS),
    message: {
        success: false,
        message: "Too many sign-in attempts. Please try again in 5 minutes.",
    },
});

const REGISTER_WINDOW_MS = 10 * minute;
export const registerLimiter = rateLimit({
    windowMs: REGISTER_WINDOW_MS,
    limit: 5,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    store: createFailOpenRedisStore("rl:register", REGISTER_WINDOW_MS),
    message: {
        success: false,
        message: "Too many registration requests. Please try again later.",
    },
});

const ADD_WINDOW_MS = 5 * minute;
export const add = rateLimit({
    windowMs: ADD_WINDOW_MS,
    limit: 50,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    store: createFailOpenRedisStore("rl:add", ADD_WINDOW_MS),
    message: {
        success: false,
        message: "Too many requests. Please slow down before submitting again.",
    },
});