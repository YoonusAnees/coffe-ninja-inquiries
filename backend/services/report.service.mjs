import {
    getEmployeeWorkloadStats,
    getInquiryStatusCounts,
} from "../repositories/report.repository.mjs";
import AppError from "../utils/AppError.mjs";
import { getOrSetCache } from "../utils/cache.mjs";
import { INQUIRY_STATUSES } from "../utils/validation/inquiry.validation.mjs";

const openStatuses = [
    "ASSIGNED",
    "IN_PROGRESS",
    "WAITING_FOR_CUSTOMER",
];

export const REPORT_CACHE_KEYS = {
    EMPLOYEE_WORKLOAD: "reports:admin:employee-workload",
    INQUIRY_STATUS: "reports:admin:inquiry-status",
};

const REPORT_TTL_SECONDS = 180;

export const getEmployeeWorkload = async (viewer) => {
    if (viewer.role !== "ADMIN") {
        throw new AppError("Only admins can view employee workload.", 403);
    }

    return getOrSetCache(
        REPORT_CACHE_KEYS.EMPLOYEE_WORKLOAD,
        REPORT_TTL_SECONDS,
        () => getEmployeeWorkloadStats(openStatuses),
    );
};

export const getInquiryStatusReport = async (viewer) => {
    if (viewer.role !== "ADMIN") {
        throw new AppError("Only admins can view inquiry reports.", 403);
    }

    return getOrSetCache(
        REPORT_CACHE_KEYS.INQUIRY_STATUS,
        REPORT_TTL_SECONDS,
        async () => {
            const rows = await getInquiryStatusCounts();
            const countsByStatus = new Map();

            for (const row of rows) {
                countsByStatus.set(row.status, row.count);
            }

            const statuses = INQUIRY_STATUSES.map((status) => ({
                status,
                count: countsByStatus.get(status) ?? 0,
            }));

            const total = statuses.reduce((sum, item) => sum + item.count, 0);

            return { total, statuses };
        },
    );
};
