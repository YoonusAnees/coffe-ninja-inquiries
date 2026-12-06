import { redisClient } from "../config/db/redis.mjs";

const isDev = process.env.NODE_ENV !== "production";

/**
 * Cache-Aside helper:
 * 1. Checks Redis for `key`.
 * 2. On Cache Hit -> returns parsed JSON immediately (skips PostgreSQL).
 * 3. On Cache Miss -> runs `fetchFn()` (PostgreSQL), saves result in Redis with TTL, and returns it.
 */
export const getOrSetCache = async (key, ttlSeconds, fetchFn) => {
    if (redisClient.isReady) {
        try {
            const cached = await redisClient.get(key);
            if (cached !== null) {
                if (isDev) {
                    console.log(`[CACHE HIT] ${key}`);
                }
                return JSON.parse(cached);
            }
        } catch (err) {
            console.error(`Redis GET failed for "${key}":`, err.message);
        }
    }

    if (isDev) {
        console.log(`[CACHE MISS] ${key}`);
    }

    const freshData = await fetchFn();

    if (redisClient.isReady && freshData !== undefined) {
        try {
            await redisClient.set(key, JSON.stringify(freshData), {
                EX: ttlSeconds,
            });
        } catch (err) {
            console.error(`Redis SET failed for "${key}":`, err.message);
        }
    }

    return freshData;
};

/**
 * Deletes one or more exact cache keys after a database write/update/delete.
 */
export const invalidateCache = async (...keys) => {
    if (!redisClient.isReady || keys.length === 0) return;

    try {
        await redisClient.del(keys);
        if (isDev) {
            console.log(`[CACHE INVALIDATED] ${keys.join(", ")}`);
        }
    } catch (err) {
        console.error("Redis DEL failed:", err.message);
    }
};

/**
 * Safely deletes grouped keys (e.g., "employees:list:*") using SCAN (never blocks Redis like KEYS *).
 */
export const invalidateCachePattern = async (pattern) => {
    if (!redisClient.isReady) return;

    try {
        const keysToDelete = [];
        for await (const entry of redisClient.scanIterator({ MATCH: pattern, COUNT: 100 })) {
            if (Array.isArray(entry)) {
                keysToDelete.push(...entry);
            } else {
                keysToDelete.push(entry);
            }
        }

        if (keysToDelete.length > 0) {
            await redisClient.del(keysToDelete);
            if (isDev) {
                console.log(`[CACHE INVALIDATED PATTERN] ${pattern} (${keysToDelete.length} keys)`);
            }
        }
    } catch (err) {
        console.error(`Redis SCAN/DEL failed for "${pattern}":`, err.message);
    }
};

export const buildCacheKey = (prefix, params = {}) => {
    const entries = Object.entries(params)
        .filter(([, value]) => value !== undefined && value !== null && value !== "")
        .sort(([a], [b]) => a.localeCompare(b));

    if (entries.length === 0) return prefix;

    const queryPart = entries.map(([k, v]) => `${k}=${String(v)}`).join(":");
    return `${prefix}:${queryPart}`;
};