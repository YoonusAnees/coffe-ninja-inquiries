import {
    notifyCustomerOfEmployeeReply,
    notifyEmployeeOfCustomerReply,
} from "../config/notificationSocket.mjs";
import { insertAttachment } from "../repositories/attachment.repository.mjs";
import {
    findInternalNotesByInquiry,
    findMessageWithAuthorById,
    findPublicEmployeeMessageInInquiry,
    findPublicRepliesByInquiry,
    findWritableInquiry,
    insertMessage,
} from "../repositories/message.repository.mjs";
import { insertNotification } from "../repositories/notification.repository.mjs";
import { withTransaction } from "../repositories/transaction.mjs";
import AppError from "../utils/AppError.mjs";
import { inquiryIdSchema } from "../utils/validation/inquiry.validation.mjs";
import {
    customerReplySchema,
    messageBodySchema,
} from "../utils/validation/message.validation.mjs";
import {
    deleteUploadedAttachment,
    uploadReplyAttachment,
    validateReplyAttachment,
} from "./attachment.service.mjs";

const ensureWritableInquiry = async (
    { inquiryId, authorId, accessScope, visibility, lock = false },
    executor,
) => {
    const inquiry = await findWritableInquiry(
        { inquiryId, authorId, accessScope, lock },
        executor,
    );

    if (!inquiry) {
        throw new AppError("Inquiry not found.", 404);
    }

    if (inquiry.status === "CLOSED") {
        const message =
            visibility === "INTERNAL"
                ? "This inquiry is closed to new internal notes."
                : "This inquiry is closed to new replies.";

        throw new AppError(message, 409);
    }

    return inquiry;
};

const createMessage = async ({
    inquiryId,
    authorId,
    accessScope,
    visibility,
    body,
    replyToMessageId = null,
    isCustomerReply = false,
    file,
}) => {
    const id = inquiryIdSchema.parse(inquiryId);

    const access = {
        inquiryId: id,
        authorId,
        accessScope,
        visibility,
    };

    let uploaded = null;

    if (file) {
        if (visibility !== "PUBLIC") {
            throw new AppError(
                "Attachments are available on public replies only.",
                400,
            );
        }

        await ensureWritableInquiry(access);

        const validated = await validateReplyAttachment(file);

        try {
            uploaded = await uploadReplyAttachment(validated);
        } catch {
            throw new AppError(
                "Could not upload the attachment. Please try again.",
                502,
            );
        }
    }

    let writesFinished = false;
    let result;

    try {
        result = await withTransaction(async (tx) => {
            const inquiry = await ensureWritableInquiry(
                { ...access, lock: true },
                tx,
            );

            if (replyToMessageId) {
                const originalMessage = await findPublicEmployeeMessageInInquiry(
                    replyToMessageId,
                    id,
                    tx,
                );

                if (!originalMessage) {
                    throw new AppError(
                        "Employee reply not found in this inquiry.",
                        404,
                    );
                }
            }

            const inserted = await insertMessage(
                {
                    inquiryId: id,
                    authorId,
                    body,
                    visibility,
                    replyToMessageId,
                },
                tx,
            );

            let attachment = null;

            if (uploaded) {
                attachment = await insertAttachment(
                    {
                        messageId: inserted.id,
                        ...uploaded,
                    },
                    tx,
                );
            }

            let notification = null;

            if (visibility === "PUBLIC") {
                if (isCustomerReply && inquiry.assignedEmployeeId) {
                    notification = {
                        recipientId: inquiry.assignedEmployeeId,
                        type: "CUSTOMER_REPLIED",
                    };
                } else if (!isCustomerReply) {
                    notification = {
                        recipientId: inquiry.customerId,
                        type: "EMPLOYEE_REPLIED",
                    };
                }
            }

            if (notification) {
                await insertNotification(
                    {
                        ...notification,
                        inquiryId: id,
                        messageId: inserted.id,
                    },
                    tx,
                );
            }

            const message = await findMessageWithAuthorById(inserted.id, tx);

            writesFinished = true;

            return {
                message: attachment ? { ...message, attachment } : message,
                notification,
            };
        });
    } catch (error) {
        if (uploaded && !writesFinished) {
            try {
                await deleteUploadedAttachment(uploaded);
            } catch {
                console.error(
                    "Attachment cleanup failed:",
                    uploaded.cloudinaryPublicId,
                );
            }
        } else if (uploaded) {
            console.error(
                "Check attachment after commit error:",
                uploaded.cloudinaryPublicId,
            );
        }

        throw error;
    }

    const { message, notification } = result;

    if (notification) {
        if (notification.type === "EMPLOYEE_REPLIED") {
            notifyCustomerOfEmployeeReply(notification.recipientId);
        } else {
            notifyEmployeeOfCustomerReply(notification.recipientId);
        }
    }

    return message;
};

export const customerSendMessage = (inquiryId, customerId, input, file) => {
    const { body, replyToMessageId } = customerReplySchema.parse(input);

    return createMessage({
        inquiryId,
        authorId: customerId,
        accessScope: "CUSTOMER",
        visibility: "PUBLIC",
        body,
        replyToMessageId,
        isCustomerReply: true,
        file,
    });
};

export const employeeSendMessage = (inquiryId, employeeId, input, file) => {
    const { body } = messageBodySchema.parse(input);

    return createMessage({
        inquiryId,
        authorId: employeeId,
        accessScope: "EMPLOYEE",
        visibility: "PUBLIC",
        body,
        file,
    });
};

export const employeeSendNote = (inquiryId, employeeId, input) => {
    const { body } = messageBodySchema.parse(input);

    return createMessage({
        inquiryId,
        authorId: employeeId,
        accessScope: "EMPLOYEE",
        visibility: "INTERNAL",
        body,
    });
};

const getPublicReplies = async (inquiryId, accessScope, viewerId) => {
    const id = inquiryIdSchema.parse(inquiryId);
    const rows = await findPublicRepliesByInquiry(id, accessScope, viewerId);

    if (rows.length === 0) {
        throw new AppError("Inquiry not found.", 404);
    }

    const repliesById = new Map();

    for (const row of rows) {
        if (!row.reply?.id) continue;

        let entry = repliesById.get(row.reply.id);
        if (!entry) {
            entry = {
                ...row.reply,
                attachment: null,
                attachments: [],
            };
            repliesById.set(row.reply.id, entry);
        }

        if (row.attachment?.id) {
            entry.attachments.push(row.attachment);
            if (!entry.attachment) {
                entry.attachment = row.attachment;
            }
        }
    }

    return Array.from(repliesById.values());
};

export const customerGetMessages = (inquiryId, customerId) => {
    return getPublicReplies(inquiryId, "CUSTOMER", customerId);
};

export const employeeGetMessage = (inquiryId, employeeId) => {
    return getPublicReplies(inquiryId, "EMPLOYEE", employeeId);
};

export const employeeGetNotes = async (inquiryId, employeeId) => {
    const id = inquiryIdSchema.parse(inquiryId);
    const rows = await findInternalNotesByInquiry(id, employeeId);

    if (rows.length === 0) {
        throw new AppError("Inquiry not found.", 404);
    }

    return rows.flatMap(({ message }) => (message?.id ? [message] : []));
};
