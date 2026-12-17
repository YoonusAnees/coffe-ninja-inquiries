import { createServer } from "node:http";
import app from "./app.mjs";
import { closeDbPool } from "./config/db/db.mjs";
import { connectRedis, disconnectRedis } from "./config/db/redis.mjs";
import {
    attachNotificationSocket,
    closeNotificationSocket,
} from "./config/notificationSocket.mjs";

const PORT = process.env.PORT || 8000;
const httpServer = createServer(app);
let isShuttingDown = false;

const closeHttpServer = () =>
    new Promise((resolve, reject) => {
        if (!httpServer.listening) {
            resolve();
            return;
        }

        httpServer.close((err) => {
            if (err) {
                reject(err);
                return;
            }
            resolve();
        });
    });

const shutdown = async (signal) => {
    if (isShuttingDown) return;
    isShuttingDown = true;

    console.log(`Received ${signal}. Shutting down gracefully...`);

    const forceTimer = setTimeout(() => {
        console.error("Graceful shutdown timed out. Forcing exit.");
        process.exit(1);
    }, 10_000);
    forceTimer.unref();

    try {
        await closeNotificationSocket();
        await closeHttpServer();
        await Promise.allSettled([disconnectRedis(), closeDbPool()]);
        clearTimeout(forceTimer);
        process.exit(0);
    } catch (error) {
        console.error("Error during graceful shutdown:", error);
        clearTimeout(forceTimer);
        process.exit(1);
    }
};

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

const startServer = async () => {
    await connectRedis();
    await attachNotificationSocket(httpServer);

    httpServer.listen(PORT, () => {
        console.log(`Server is Running On Port ${PORT}`);
    });
};

startServer();
