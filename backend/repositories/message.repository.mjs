import { and, asc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";

import { db } from "../config/db/db.mjs";
import { attachments } from "../config/db/schema/schema.attachments.mjs";
import { customer } from "../config/db/schema/schema.customers.mjs";
import { employee } from "../config/db/schema/schema.employees.mjs";
import { inquiries } from "../config/db/schema/schema.inquiries.mjs";
import { messages } from "../config/db/schema/schema.messages.mjs";
import { users } from "../config/db/schema/schema.users.mjs";

const originalMessages = alias(messages, "original_messages");

const resolveAccessColumn = (accessScope) =>
    accessScope === "CUSTOMER"
        ? inquiries.customerId
        : inquiries.assignedEmployeeId;

const messageFields = {
    id: messages.id,
    authorId: messages.authorId,
    authorName:
        sql`COALESCE(${customer.fullName}, ${employee.fullName}, ${users.email})`.as(
            "author_name",
        ),
    authorRole: users.role,
    body: messages.body,
    replyToMessageId: messages.replyToMessageId,
    originalBody: originalMessages.body,
    createdAt: messages.createdAt,
};

export const findWritableInquiry = async (
    { inquiryId, authorId, accessScope, lock = false },
    executor = db,
) => {
    if (lock && (!executor || executor === db)) {
        throw new TypeError(
            "findWritableInquiry with lock=true must be called with a transaction executor.",
        );
    }

    const accessColumn = resolveAccessColumn(accessScope);
    const query = executor
        .select({
            id: inquiries.id,
            status: inquiries.status,
            customerId: inquiries.customerId,
            assignedEmployeeId: inquiries.assignedEmployeeId,
        })
        .from(inquiries)
        .where(and(eq(inquiries.id, inquiryId), eq(accessColumn, authorId)));

    const [inquiry] = lock ? await query.for("update") : await query;
    return inquiry ?? null;
};

export const findPublicEmployeeMessageInInquiry = async (
    messageId,
    inquiryId,
    executor = db,
) => {
    const [originalMessage] = await executor
        .select({ id: messages.id })
        .from(messages)
        .innerJoin(users, eq(users.id, messages.authorId))
        .where(
            and(
                eq(messages.id, messageId),
                eq(messages.inquiryId, inquiryId),
                eq(messages.visibility, "PUBLIC"),
                eq(users.role, "EMPLOYEE"),
            ),
        )
        .limit(1);

    return originalMessage ?? null;
};

export const insertMessage = async (
    { inquiryId, authorId, body, visibility, replyToMessageId = null },
    executor = db,
) => {
    const [inserted] = await executor
        .insert(messages)
        .values({
            inquiryId,
            authorId,
            body,
            visibility,
            replyToMessageId,
        })
        .returning({ id: messages.id });

    return inserted;
};

export const findMessageWithAuthorById = async (messageId, executor = db) => {
    const [message] = await executor
        .select(messageFields)
        .from(messages)
        .leftJoin(
            originalMessages,
            eq(messages.replyToMessageId, originalMessages.id),
        )
        .innerJoin(users, eq(users.id, messages.authorId))
        .leftJoin(customer, eq(customer.userId, users.id))
        .leftJoin(employee, eq(employee.userId, users.id))
        .where(eq(messages.id, messageId))
        .limit(1);

    return message ?? null;
};

export const findPublicRepliesByInquiry = async (
    inquiryId,
    accessScope,
    viewerId,
    executor = db,
) => {
    const accessColumn = resolveAccessColumn(accessScope);

    return executor
        .select({
            reply: messageFields,
            attachment: {
                id: attachments.id,
                originalName: attachments.originalName,
                mimeType: attachments.mimeType,
                sizeBytes: attachments.sizeBytes,
            },
        })
        .from(inquiries)
        .leftJoin(
            messages,
            and(
                eq(messages.inquiryId, inquiries.id),
                eq(messages.visibility, "PUBLIC"),
            ),
        )
        .leftJoin(
            originalMessages,
            eq(messages.replyToMessageId, originalMessages.id),
        )
        .leftJoin(attachments, eq(attachments.messageId, messages.id))
        .leftJoin(users, eq(users.id, messages.authorId))
        .leftJoin(customer, eq(customer.userId, users.id))
        .leftJoin(employee, eq(employee.userId, users.id))
        .where(and(eq(inquiries.id, inquiryId), eq(accessColumn, viewerId)))
        .orderBy(
            asc(messages.createdAt),
            asc(messages.id),
            asc(attachments.createdAt),
            asc(attachments.id),
        );
};

export const findInternalNotesByInquiry = async (
    inquiryId,
    employeeId,
    executor = db,
) => {
    return executor
        .select({ message: messageFields })
        .from(inquiries)
        .leftJoin(
            messages,
            and(
                eq(messages.inquiryId, inquiries.id),
                eq(messages.visibility, "INTERNAL"),
            ),
        )
        .leftJoin(
            originalMessages,
            eq(messages.replyToMessageId, originalMessages.id),
        )
        .leftJoin(users, eq(users.id, messages.authorId))
        .leftJoin(customer, eq(customer.userId, users.id))
        .leftJoin(employee, eq(employee.userId, users.id))
        .where(
            and(
                eq(inquiries.id, inquiryId),
                eq(inquiries.assignedEmployeeId, employeeId),
            ),
        )
        .orderBy(asc(messages.createdAt), asc(messages.id));
};
