import { createClient } from "redis";

export const redisClient = createClient({
    url: process.env.REDIS_URL || "redis://127.0.0.1:6379",
    socket: {
        connectTimeout: 3000,
        reconnectStrategy: (retries) => Math.min(retries * 500, 10000),
    },
});

redisClient.on("error", (err) => {
    console.error("Redis Client Error:", err.message);
});

redisClient.on("ready", () => {
    console.log("Redis connected and ready");
});

export const connectRedis = async (startupTimeoutMs = 3000) => {
    if (redisClient.isOpen) return;

    const connectPromise = redisClient.connect().catch((err) => {
        console.error("Redis initial connection failed:", err.message);
    });

    let timer;
    const timeoutPromise = new Promise((resolve) => {
        timer = setTimeout(() => {
            console.warn(
                `Redis did not connect within ${startupTimeoutMs}ms. Starting server with PostgreSQL fallback...`,
            );
            resolve();
        }, startupTimeoutMs);
    });

    await Promise.race([connectPromise, timeoutPromise]);
    clearTimeout(timer);
};

export const disconnectRedis = async () => {
    if (!redisClient.isOpen) return;

    try {
        await redisClient.quit();
    } catch {
        redisClient.disconnect();
    }
};
