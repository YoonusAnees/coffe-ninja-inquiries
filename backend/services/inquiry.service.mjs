import { notifyEmployeeInboxChanged } from "../config/notificationSocket.mjs";
import {
    findAllAdminInquiries,
    findAssignedInquiriesPaginated,
    findAssignedInquiryById,
    findAssignedInquiryForUpdate,
    findCustomerInquiriesPaginated,
    findCustomerInquiryById,
    findInquiryByIdForUpdate,
    findResolvedInquiryForUpdate,
    insertAssignment,
    insertInquiry,
    insertStatusHistory,
    updateAssignedInquiryById,
    updateInquiryById,
} from "../repositories/inquiry.repository.mjs";
import { insertNotification } from "../repositories/notification.repository.mjs";
import { withTransaction } from "../repositories/transaction.mjs";
import {
    findAssignableEmployeesPaginated,
    findEmployeeAssigneeForShare,
} from "../repositories/user.repository.mjs";
import AppError from "../utils/AppError.mjs";
import {
    buildCacheKey,
    getOrSetCache,
    invalidateCache,
    invalidateCachePattern,
} from "../utils/cache.mjs";
import {
    assignableEmployeeQuerySchema,
    assignedInquiryQuerySchema,
    assignInquirySchema,
    createInquirySchema,
    employeeInquiryStatusSchema,
    inquiryIdSchema,
    myInquiryQuerySchema,
    resolvedActionSchema,
} from "../utils/validation/inquiry.validation.mjs";
import { REPORT_CACHE_KEYS } from "./report.service.mjs";

const ADMIN_INQUIRIES_CACHE_KEY = "inquiries:admin:all";
const LIST_CACHE_TTL_SECONDS = 60;
const ASSIGNABLE_EMPLOYEES_TTL_SECONDS = 300;

const allowedEmployeeTransitions = {
    ASSIGNED: ["IN_PROGRESS"],
    IN_PROGRESS: ["WAITING_FOR_CUSTOMER", "RESOLVED"],
    WAITING_FOR_CUSTOMER: ["IN_PROGRESS", "RESOLVED"],
};

const formatInquiry = ({ number, ...inquiryDetails }) => {
    const year = inquiryDetails.createdAt.getUTCFullYear();
    const paddedNumber = String(number).padStart(4, "0");

    return {
        ...inquiryDetails,
        reference: `INQ-ID-${year}-${paddedNumber}`,
    };
};

export const createInqury = async (customerId, data) => {
    const { subject, description } = createInquirySchema.parse(data);

    const inquiry = await insertInquiry({ customerId, subject, description });
    const formatted = formatInquiry(inquiry);

    await Promise.all([
        invalidateCachePattern(`inquiries:customer:${customerId}:*`),
        invalidateCache(
            ADMIN_INQUIRIES_CACHE_KEY,
            REPORT_CACHE_KEYS.INQUIRY_STATUS,
        ),
    ]);

    return formatted;
};

export const listMyInquiries = async (customerId, queryString = {}) => {
    const params = myInquiryQuerySchema.parse(queryString);

    const runQuery = async () => {
        const result = await findCustomerInquiriesPaginated(customerId, params);

        return {
            inquiries: result.rows.map(formatInquiry),
            pagination: result.pagination,
        };
    };

    if (params.search) {
        return runQuery();
    }

    const cacheKey = buildCacheKey(`inquiries:customer:${customerId}`, {
        page: params.page,
        limit: params.limit,
        status: params.status,
    });

    return getOrSetCache(cacheKey, LIST_CACHE_TTL_SECONDS, runQuery);
};

export const getMyInquryById = async (customerId, dataId) => {
    const inquiryId = inquiryIdSchema.parse(dataId);
    const inquiry = await findCustomerInquiryById(inquiryId, customerId);

    if (!inquiry) {
        throw new AppError("Inquiry not Found", 404);
    }

    return formatInquiry(inquiry);
};

export const inquriesAdmin = async () => {
    return getOrSetCache(
        ADMIN_INQUIRIES_CACHE_KEY,
        LIST_CACHE_TTL_SECONDS,
        async () => {
            const rows = await findAllAdminInquiries();
            return rows.map(formatInquiry);
        },
    );
};

export const listAssignableEmployee = async (queryString = {}) => {
    const params = assignableEmployeeQuerySchema.parse(queryString);

    if (params.search) {
        return findAssignableEmployeesPaginated(params);
    }

    const cacheKey = buildCacheKey("employees:assignable", {
        page: params.page,
        limit: params.limit,
    });

    return getOrSetCache(cacheKey, ASSIGNABLE_EMPLOYEES_TTL_SECONDS, () =>
        findAssignableEmployeesPaginated(params),
    );
};

export const assignInquiry = async (inquiryId, adminId, data) => {
    const id = inquiryIdSchema.parse(inquiryId);
    const { employeeId, priority, version } = assignInquirySchema.parse(data);

    const txResult = await withTransaction(async (tx) => {
        const inquiry = await findInquiryByIdForUpdate(id, tx);

        if (!inquiry) {
            throw new AppError("Inquiry not Found", 404);
        }

        if (inquiry.version !== version) {
            throw new AppError("This Inquiry was updated", 409);
        }

        if (inquiry.status === "RESOLVED") {
            throw new AppError("Inquiry Resolved", 409);
        }

        if (inquiry.status === "CLOSED") {
            throw new AppError("Inquiry CLOSED", 409);
        }

        const assignee = await findEmployeeAssigneeForShare(employeeId, tx);

        if (!assignee || assignee.role !== "EMPLOYEE" || !assignee.isActive) {
            throw new AppError("Not an Employee", 400);
        }

        const employeeChanged = inquiry.assignedEmployeeId !== employeeId;
        const nextPriority = priority === undefined ? inquiry.priority : priority;
        const nextStatus = inquiry.status === "NEW" ? "ASSIGNED" : inquiry.status;
        const statusChanged = nextStatus !== inquiry.status;

        if (!employeeChanged && !statusChanged && nextPriority === inquiry.priority) {
            return {
                inquiry: formatInquiry(inquiry),
                didMutate: false,
            };
        }

        const updatedInquiry = await updateInquiryById(
            id,
            {
                assignedEmployeeId: employeeId,
                priority: nextPriority,
                status: nextStatus,
                version: inquiry.version + 1,
                updatedAt: new Date(),
            },
            tx,
        );

        if (employeeChanged) {
            await insertAssignment(
                { inquiryId: id, employeeId, assignedBy: adminId },
                tx,
            );

            await insertNotification(
                {
                    recipientId: employeeId,
                    inquiryId: id,
                    type: "INQUIRY_ASSIGNED",
                },
                tx,
            );
        }

        if (statusChanged) {
            await insertStatusHistory(
                {
                    inquiryId: id,
                    changedBy: adminId,
                    fromStatus: inquiry.status,
                    toStatus: nextStatus,
                },
                tx,
            );
        }

        return {
            inquiry: formatInquiry(updatedInquiry),
            didMutate: true,
            customerId: inquiry.customerId,
            previousEmployeeId: inquiry.assignedEmployeeId,
            notificationRecipientId: employeeChanged ? employeeId : null,
        };
    });

    if (txResult.didMutate) {
        const invalidations = [
            invalidateCache(
                ADMIN_INQUIRIES_CACHE_KEY,
                REPORT_CACHE_KEYS.INQUIRY_STATUS,
                REPORT_CACHE_KEYS.EMPLOYEE_WORKLOAD,
            ),
            invalidateCachePattern(`inquiries:customer:${txResult.customerId}:*`),
            invalidateCachePattern(`inquiries:employee:${employeeId}:*`),
        ];

        if (
            txResult.previousEmployeeId &&
            txResult.previousEmployeeId !== employeeId
        ) {
            invalidations.push(
                invalidateCachePattern(
                    `inquiries:employee:${txResult.previousEmployeeId}:*`,
                ),
            );
        }

        await Promise.all(invalidations);
    }

    if (txResult.notificationRecipientId) {
        notifyEmployeeInboxChanged(txResult.notificationRecipientId);
    }

    return txResult.inquiry;
};

export const getAssignedInquires = async (employeeId, queryString = {}) => {
    const params = assignedInquiryQuerySchema.parse(queryString);

    const runQuery = async () => {
        const result = await findAssignedInquiriesPaginated(employeeId, params);

        return {
            inquiries: result.rows.map(formatInquiry),
            pagination: result.pagination,
        };
    };

    if (params.search) {
        return runQuery();
    }

    const cacheKey = buildCacheKey(`inquiries:employee:${employeeId}`, {
        page: params.page,
        limit: params.limit,
        status: params.status,
        priority: params.priority,
    });

    return getOrSetCache(cacheKey, LIST_CACHE_TTL_SECONDS, runQuery);
};

export const getAssignedInquiry = async (inquiryId, employeeId) => {
    const id = inquiryIdSchema.parse(inquiryId);
    const inquiry = await findAssignedInquiryById(id, employeeId);

    if (!inquiry) {
        throw new AppError("Inquiry not found", 404);
    }

    return formatInquiry(inquiry);
};

export const updateAssignedInquiryStatus = async (inquiryId, employeeId, data) => {
    const id = inquiryIdSchema.parse(inquiryId);
    const { status, version } = employeeInquiryStatusSchema.parse(data);

    const txResult = await withTransaction(async (tx) => {
        const inquiry = await findAssignedInquiryForUpdate(id, employeeId, tx);

        if (!inquiry) {
            throw new AppError("Inquiry not found.", 404);
        }

        if (inquiry.version !== version) {
            throw new AppError("This inquiry was updated. Refresh and try again.", 409);
        }

        const allowedNext = allowedEmployeeTransitions[inquiry.status] ?? [];
        if (!allowedNext.includes(status)) {
            throw new AppError("This status change is not allowed.", 409);
        }

        const updatedInquiry = await updateAssignedInquiryById(
            id,
            employeeId,
            {
                status,
                version: inquiry.version + 1,
                updatedAt: new Date(),
            },
            tx,
        );

        if (!updatedInquiry) {
            throw new AppError(
                "Inquiry not found or no longer assigned to you.",
                404,
            );
        }

        await insertStatusHistory(
            {
                inquiryId: id,
                changedBy: employeeId,
                fromStatus: inquiry.status,
                toStatus: status,
            },
            tx,
        );

        return {
            inquiry: formatInquiry(updatedInquiry),
            customerId: inquiry.customerId,
        };
    });

    await Promise.all([
        invalidateCachePattern(`inquiries:customer:${txResult.customerId}:*`),
        invalidateCachePattern(`inquiries:employee:${employeeId}:*`),
        invalidateCache(
            ADMIN_INQUIRIES_CACHE_KEY,
            REPORT_CACHE_KEYS.INQUIRY_STATUS,
            REPORT_CACHE_KEYS.EMPLOYEE_WORKLOAD,
        ),
    ]);

    return txResult.inquiry;
};

const changeResolvedInquiryStatus = async (inquiryId, admin, data, nextStatus) => {
    if (admin.role !== "ADMIN") {
        throw new AppError("Only admins can reopen or close inquiries.", 403);
    }

    const id = inquiryIdSchema.parse(inquiryId);
    const { version } = resolvedActionSchema.parse(data);

    const txResult = await withTransaction(async (tx) => {
        const inquiry = await findResolvedInquiryForUpdate(id, tx);

        if (!inquiry) {
            throw new AppError("Inquiry not found.", 404);
        }

        if (inquiry.version !== version) {
            throw new AppError("This inquiry was updated. Refresh and try again.", 409);
        }

        if (inquiry.status !== "RESOLVED") {
            throw new AppError("This action requires a resolved inquiry.", 409);
        }

        const updatedInquiry = await updateInquiryById(
            id,
            {
                status: nextStatus,
                version: inquiry.version + 1,
                updatedAt: new Date(),
            },
            tx,
        );

        await insertStatusHistory(
            {
                inquiryId: id,
                changedBy: admin.id,
                fromStatus: inquiry.status,
                toStatus: updatedInquiry.status,
            },
            tx,
        );

        return {
            inquiry: formatInquiry(updatedInquiry),
            customerId: inquiry.customerId,
            assignedEmployeeId: inquiry.assignedEmployeeId,
        };
    });

    const invalidations = [
        invalidateCachePattern(`inquiries:customer:${txResult.customerId}:*`),
        invalidateCache(
            ADMIN_INQUIRIES_CACHE_KEY,
            REPORT_CACHE_KEYS.INQUIRY_STATUS,
            REPORT_CACHE_KEYS.EMPLOYEE_WORKLOAD,
        ),
    ];

    if (txResult.assignedEmployeeId) {
        invalidations.push(
            invalidateCachePattern(
                `inquiries:employee:${txResult.assignedEmployeeId}:*`,
            ),
        );
    }

    await Promise.all(invalidations);

    return txResult.inquiry;
};

export const reopenInquiry = (inquiryId, admin, data) =>
    changeResolvedInquiryStatus(inquiryId, admin, data, "IN_PROGRESS");

export const closeInquiry = (inquiryId, admin, data) =>
    changeResolvedInquiryStatus(inquiryId, admin, data, "CLOSED");
