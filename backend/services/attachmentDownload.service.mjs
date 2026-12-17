import { cloudinary } from "../config/cloudinary.mjs";
import { findAuthorizedAttachmentForDownload } from "../repositories/attachment.repository.mjs";
import AppError from "../utils/AppError.mjs";
import { attachmentIdSchema } from "../utils/validation/attachment.validation.mjs";

export const downloadReplyAttachment = async (attachmentId, viewer) => {
    const id = attachmentIdSchema.parse(attachmentId);

    if (viewer.role !== "CUSTOMER" && viewer.role !== "EMPLOYEE") {
        throw new AppError("This download is for customers and employees.", 403);
    }

    const file = await findAuthorizedAttachmentForDownload(
        id,
        viewer.role,
        viewer.id,
    );

    if (!file) {
        throw new AppError("Attachment not found.", 404);
    }

    let format = "";

    if (file.mimeType === "image/png") {
        format = "png";
    } else if (file.mimeType === "image/jpeg") {
        format = "jpg";
    }

    const signedUrl = cloudinary.utils.private_download_url(
        file.publicId,
        format,
        {
            resource_type: file.resourceType,
            type: "authenticated",
        },
    );

    try {
        const response = await fetch(signedUrl, {
            signal: AbortSignal.timeout(20_000),
        });

        if (!response.ok) {
            console.error(
                "Cloudinary attachment download failed:",
                response.status,
                response.headers.get("x-cld-error"),
            );
            await response.body?.cancel();
            throw new AppError("The attachment could not be downloaded.", 502);
        }

        const buffer = Buffer.from(await response.arrayBuffer());

        return {
            buffer,
            originalName: file.originalName,
            mimeType: file.mimeType,
        };
    } catch (error) {
        if (error instanceof AppError) throw error;

        throw new AppError("Attachment storage is temporarily unavailable.", 502);
    }
};
