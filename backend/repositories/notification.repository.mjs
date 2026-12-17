import { and, desc, eq, isNull, sql } from "drizzle-orm";

import { db } from "../config/db/db.mjs";
import { notifications } from "../config/db/schema/schema.notifications.mjs";
import { APIHelper } from "../utils/apiHelper.mjs";

const notificationFields = {
    id: notifications.id,
    type: notifications.type,
    inquiryId: notifications.inquiryId,
    messageId: notifications.messageId,
    readAt: notifications.readAt,
    createdAt: notifications.createdAt,
};

export const insertNotification = async (
    { recipientId, inquiryId, messageId = null, type },
    executor = db,
) => {
    await executor.insert(notifications).values({
        recipientId,
        inquiryId,
        messageId,
        type,
    });
};

export const findNotificationsPaginatedWithUnreadCount = async (
    recipientId,
    params,
    executor = db,
) => {
    const query = executor
        .select(notificationFields)
        .from(notifications)
        .orderBy(desc(notifications.createdAt), desc(notifications.id));

    const [{ rows, pagination }, [unreadRow]] = await Promise.all([
        new APIHelper(query, params, [
            eq(notifications.recipientId, recipientId),
        ]).pagination(),
        executor
            .select({ count: sql`count(*)::int` })
            .from(notifications)
            .where(
                and(
                    eq(notifications.recipientId, recipientId),
                    isNull(notifications.readAt),
                ),
            ),
    ]);

    return {
        notifications: rows,
        pagination,
        unreadCount: unreadRow?.count ?? 0,
    };
};

export const markNotificationRead = async (
    notificationId,
    recipientId,
    executor = db,
) => {
    const [notification] = await executor
        .update(notifications)
        .set({
            readAt: sql`coalesce(${notifications.readAt}, now())`,
        })
        .where(
            and(
                eq(notifications.id, notificationId),
                eq(notifications.recipientId, recipientId),
            ),
        )
        .returning(notificationFields);

    return notification ?? null;
};
