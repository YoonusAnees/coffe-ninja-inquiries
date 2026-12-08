import { createClient } from "redis";

export const redisClient = createClient({
    url: process.env.REDIS_URL || "redis://127.0.0.1:6379",
});

// Prevent unhandled Redis errors from crashing the Node.js process
redisClient.on("error", (err) => {
    console.error("Redis Client Error:", err.message);
});

export const connectRedis = async () => {
    try {
        if (!redisClient.isOpen) {
            await redisClient.connect();
            console.log("Redis connected");
        }
    } catch (err) {
        console.error("Redis initial connection failed:", err.message);
        // Notice we do NOT call process.exit(1) here—if Redis is down,
        // our cache helper will safely fall back to PostgreSQL.
    }
};