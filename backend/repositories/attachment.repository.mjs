import { and, eq } from "drizzle-orm";

import { db } from "../config/db/db.mjs";
import { attachments } from "../config/db/schema/schema.attachments.mjs";
import { inquiries } from "../config/db/schema/schema.inquiries.mjs";
import { messages } from "../config/db/schema/schema.messages.mjs";

export const insertAttachment = async (
    {
        messageId,
        cloudinaryPublicId,
        resourceType,
        originalName,
        mimeType,
        sizeBytes,
    },
    executor = db,
) => {
    const [savedAttachment] = await executor
        .insert(attachments)
        .values({
            messageId,
            cloudinaryPublicId,
            resourceType,
            originalName,
            mimeType,
            sizeBytes,
        })
        .returning({
            id: attachments.id,
            originalName: attachments.originalName,
            mimeType: attachments.mimeType,
            sizeBytes: attachments.sizeBytes,
        });

    return savedAttachment;
};

export const findAuthorizedAttachmentForDownload = async (
    attachmentId,
    viewerRole,
    viewerId,
    executor = db,
) => {
    const accessCheck =
        viewerRole === "CUSTOMER"
            ? eq(inquiries.customerId, viewerId)
            : eq(inquiries.assignedEmployeeId, viewerId);

    const [file] = await executor
        .select({
            publicId: attachments.cloudinaryPublicId,
            resourceType: attachments.resourceType,
            originalName: attachments.originalName,
            mimeType: attachments.mimeType,
        })
        .from(attachments)
        .innerJoin(messages, eq(messages.id, attachments.messageId))
        .innerJoin(inquiries, eq(inquiries.id, messages.inquiryId))
        .where(
            and(
                eq(attachments.id, attachmentId),
                eq(messages.visibility, "PUBLIC"),
                accessCheck,
            ),
        )
        .limit(1);

    return file ?? null;
};
