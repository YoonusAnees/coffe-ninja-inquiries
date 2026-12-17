import { z } from "zod";

import { paginationSchema, uuidSchema } from "./common.validation.mjs";

export const listUsersQuerySchema = paginationSchema
    .extend({
        search: z.string().trim().max(150).optional(),
        isActive: z
            .enum(["true", "false"])
            .transform((value) => value === "true")
            .optional(),
    })
    .strict();

export const registerSchema = z
    .object({
        fullName: z.string().trim().min(1).max(150),
        email: z.string().trim().toLowerCase().min(1).max(254).email(),
        password: z
            .string()
            .min(15)
            .refine(
                (password) => Buffer.byteLength(password, "utf8") <= 72,
                "Password must be 72 bytes or fewer",
            ),
        phone: z.string().trim().max(32).optional(),
    })
    .strict();

export const loginSchema = z
    .object({
        email: z.string().trim().toLowerCase().max(254).email(),
        password: z
            .string()
            .min(1)
            .refine(
                (password) => Buffer.byteLength(password, "utf8") <= 72,
                "Password must be 72 bytes or fewer",
            ),
    })
    .strict();

export const employeeStatusSchema = z
    .object({
        isActive: z.boolean(),
    })
    .strict();

export const employeeIdSchema = z.string().uuid("Invalid employee ID.");

export const tokenPayloadSchema = z.object({
    id: uuidSchema,
});
