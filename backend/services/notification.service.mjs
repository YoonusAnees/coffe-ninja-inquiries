import {
    findNotificationsPaginatedWithUnreadCount,
    markNotificationRead,
} from "../repositories/notification.repository.mjs";
import AppError from "../utils/AppError.mjs";
import { uuidSchema } from "../utils/validation/common.validation.mjs";
import { notificationQuerySchema } from "../utils/validation/notification.validation.mjs";

export const getMyNotifications = async (userId, queryString = {}) => {
    const recipientId = uuidSchema.parse(userId);
    const params = notificationQuerySchema.parse(queryString);

    return findNotificationsPaginatedWithUnreadCount(recipientId, params);
};

export const markMyNotificationRead = async (notificationId, userId) => {
    const id = uuidSchema.parse(notificationId);
    const recipientId = uuidSchema.parse(userId);

    const notification = await markNotificationRead(id, recipientId);

    if (!notification) {
        throw new AppError("Notification not found.", 404);
    }

    return notification;
};
