import { z } from "zod";

import { uuidSchema } from "./common.validation.mjs";

export const messageBodySchema = z
    .object({
        body: z.string().trim().min(1).max(50000),
    })
    .strict();

export const customerReplySchema = messageBodySchema.extend({
    replyToMessageId: uuidSchema.optional(),
});
