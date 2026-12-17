import { and, asc, count, desc, eq, inArray } from "drizzle-orm";

import { db } from "../config/db/db.mjs";
import { employee } from "../config/db/schema/schema.employees.mjs";
import { inquiries } from "../config/db/schema/schema.inquiries.mjs";
import { users } from "../config/db/schema/schema.users.mjs";

export const getEmployeeWorkloadStats = async (openStatuses, executor = db) => {
    const openCount = count(inquiries.id);

    return executor
        .select({
            employeeId: employee.userId,
            fullName: employee.fullName,
            isActive: users.isActive,
            openInquiryCount: openCount,
        })
        .from(employee)
        .innerJoin(users, eq(users.id, employee.userId))
        .leftJoin(
            inquiries,
            and(
                eq(inquiries.assignedEmployeeId, employee.userId),
                inArray(inquiries.status, openStatuses),
            ),
        )
        .where(eq(users.role, "EMPLOYEE"))
        .groupBy(employee.userId, employee.fullName, users.isActive)
        .orderBy(
            desc(users.isActive),
            asc(openCount),
            asc(employee.fullName),
            asc(employee.userId),
        );
};

export const getInquiryStatusCounts = async (executor = db) => {
    return executor
        .select({
            status: inquiries.status,
            count: count(),
        })
        .from(inquiries)
        .groupBy(inquiries.status);
};
