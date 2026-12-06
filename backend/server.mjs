import app from "./app.mjs";
import { createServer } from "node:http";
import { attachNotificationSocket } from "./config/notificationSocket.mjs";
import { connectRedis } from "./config/db/redis.mjs";

const PORT = process.env.PORT || 8000;
const httpServer = createServer(app);

const startServer = async () => {
    await connectRedis();
    await attachNotificationSocket(httpServer);

    httpServer.listen(PORT, () => {
        console.log(`Server is Running On Port ${PORT}`);
    });
};

startServer();