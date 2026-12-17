import { z } from "zod";

import {
    inquiryPriorityEnum,
    inquiryStatusEnum,
} from "../../config/db/schema/schema.inquiries.mjs";
import { paginationSchema, uuidSchema } from "./common.validation.mjs";

export const INQUIRY_STATUSES = inquiryStatusEnum.enumValues;
export const INQUIRY_PRIORITIES = inquiryPriorityEnum.enumValues;

export const inquiryIdSchema = uuidSchema;

export const myInquiryQuerySchema = paginationSchema
    .extend({
        search: z.string().trim().max(150).optional(),
        status: z.enum(INQUIRY_STATUSES).optional(),
    })
    .strict();

export const assignableEmployeeQuerySchema = paginationSchema
    .extend({
        search: z.string().trim().max(150).optional(),
    })
    .strict();

export const assignedInquiryQuerySchema = paginationSchema
    .extend({
        search: z.string().trim().max(150).optional(),
        status: z.enum(INQUIRY_STATUSES).optional(),
        priority: z.enum(INQUIRY_PRIORITIES).optional(),
    })
    .strict();

export const createInquirySchema = z
    .object({
        subject: z.string().trim().min(1).max(150),
        description: z.string().trim().min(1).max(5000),
    })
    .strict();

export const assignInquirySchema = z
    .object({
        employeeId: uuidSchema,
        priority: z.enum(INQUIRY_PRIORITIES).optional(),
        version: z.number().int().positive(),
    })
    .strict();

export const employeeInquiryStatusSchema = z
    .object({
        status: z.enum(["IN_PROGRESS", "WAITING_FOR_CUSTOMER", "RESOLVED"]),
        version: z.number().int().positive(),
    })
    .strict();

export const resolvedActionSchema = z
    .object({
        version: z.number().int().positive(),
    })
    .strict();
