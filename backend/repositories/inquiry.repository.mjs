import { and, desc, eq } from "drizzle-orm";

import { db } from "../config/db/db.mjs";
import { assignments } from "../config/db/schema/schema.assignments.mjs";
import { customer } from "../config/db/schema/schema.customers.mjs";
import { employee } from "../config/db/schema/schema.employees.mjs";
import { inquiries } from "../config/db/schema/schema.inquiries.mjs";
import { statusHistory } from "../config/db/schema/schema.statusHistory.mjs";
import { APIHelper } from "../utils/apiHelper.mjs";

export const insertInquiry = async (
    { customerId, subject, description },
    executor = db,
) => {
    const [inquiry] = await executor
        .insert(inquiries)
        .values({
            customerId,
            subject,
            description,
        })
        .returning({
            id: inquiries.id,
            number: inquiries.number,
            subject: inquiries.subject,
            description: inquiries.description,
            status: inquiries.status,
            priority: inquiries.priority,
            createdAt: inquiries.createdAt,
        });

    return inquiry;
};

export const findCustomerInquiriesPaginated = async (
    customerId,
    params,
    executor = db,
) => {
    const query = executor
        .select({
            id: inquiries.id,
            number: inquiries.number,
            subject: inquiries.subject,
            status: inquiries.status,
            createdAt: inquiries.createdAt,
        })
        .from(inquiries)
        .orderBy(desc(inquiries.createdAt), desc(inquiries.number));

    return new APIHelper(query, params, [eq(inquiries.customerId, customerId)])
        .search(inquiries.subject)
        .filter({ status: inquiries.status })
        .pagination();
};

export const findCustomerInquiryById = async (
    inquiryId,
    customerId,
    executor = db,
) => {
    const [inquiry] = await executor
        .select({
            id: inquiries.id,
            number: inquiries.number,
            subject: inquiries.subject,
            description: inquiries.description,
            status: inquiries.status,
            createdAt: inquiries.createdAt,
        })
        .from(inquiries)
        .where(and(eq(inquiries.id, inquiryId), eq(inquiries.customerId, customerId)))
        .limit(1);

    return inquiry ?? null;
};

export const findAllAdminInquiries = async (executor = db) => {
    return executor
        .select({
            id: inquiries.id,
            number: inquiries.number,
            subject: inquiries.subject,
            status: inquiries.status,
            priority: inquiries.priority,
            customerName: customer.fullName,
            assignedEmployeeId: inquiries.assignedEmployeeId,
            assignedEmployeeName: employee.fullName,
            version: inquiries.version,
            createdAt: inquiries.createdAt,
        })
        .from(inquiries)
        .innerJoin(customer, eq(customer.userId, inquiries.customerId))
        .leftJoin(employee, eq(employee.userId, inquiries.assignedEmployeeId))
        .orderBy(desc(inquiries.createdAt), desc(inquiries.number));
};

export const findAssignedInquiriesPaginated = async (
    employeeId,
    params,
    executor = db,
) => {
    const query = executor
        .select({
            id: inquiries.id,
            number: inquiries.number,
            subject: inquiries.subject,
            status: inquiries.status,
            priority: inquiries.priority,
            createdAt: inquiries.createdAt,
        })
        .from(inquiries)
        .orderBy(desc(inquiries.createdAt), desc(inquiries.number));

    return new APIHelper(query, params, [
        eq(inquiries.assignedEmployeeId, employeeId),
    ])
        .search(inquiries.subject)
        .filter({
            status: inquiries.status,
            priority: inquiries.priority,
        })
        .pagination();
};

export const findAssignedInquiryById = async (
    inquiryId,
    employeeId,
    executor = db,
) => {
    const [inquiry] = await executor
        .select({
            id: inquiries.id,
            number: inquiries.number,
            subject: inquiries.subject,
            description: inquiries.description,
            status: inquiries.status,
            priority: inquiries.priority,
            version: inquiries.version,
            createdAt: inquiries.createdAt,
        })
        .from(inquiries)
        .where(
            and(
                eq(inquiries.id, inquiryId),
                eq(inquiries.assignedEmployeeId, employeeId),
            ),
        )
        .limit(1);

    return inquiry ?? null;
};

const assertTransaction = (tx, fnName) => {
    if (!tx || tx === db) {
        throw new TypeError(`${fnName} must be called with a transaction executor.`);
    }
};

export const findInquiryByIdForUpdate = async (inquiryId, tx) => {
    assertTransaction(tx, "findInquiryByIdForUpdate");
    const [inquiry] = await tx
        .select()
        .from(inquiries)
        .where(eq(inquiries.id, inquiryId))
        .for("update");

    return inquiry ?? null;
};

export const findAssignedInquiryForUpdate = async (
    inquiryId,
    employeeId,
    tx,
) => {
    assertTransaction(tx, "findAssignedInquiryForUpdate");
    const [inquiry] = await tx
        .select()
        .from(inquiries)
        .where(
            and(
                eq(inquiries.id, inquiryId),
                eq(inquiries.assignedEmployeeId, employeeId),
            ),
        )
        .for("update");

    return inquiry ?? null;
};

export const findResolvedInquiryForUpdate = async (inquiryId, tx) => {
    assertTransaction(tx, "findResolvedInquiryForUpdate");
    const [inquiry] = await tx
        .select({
            customerId: inquiries.customerId,
            assignedEmployeeId: inquiries.assignedEmployeeId,
            status: inquiries.status,
            version: inquiries.version,
        })
        .from(inquiries)
        .where(eq(inquiries.id, inquiryId))
        .for("update");

    return inquiry ?? null;
};

export const updateInquiryById = async (inquiryId, values, executor = db) => {
    const [updatedInquiry] = await executor
        .update(inquiries)
        .set(values)
        .where(eq(inquiries.id, inquiryId))
        .returning();

    return updatedInquiry ?? null;
};

export const updateAssignedInquiryById = async (
    inquiryId,
    employeeId,
    values,
    executor = db,
) => {
    const [updatedInquiry] = await executor
        .update(inquiries)
        .set(values)
        .where(
            and(
                eq(inquiries.id, inquiryId),
                eq(inquiries.assignedEmployeeId, employeeId),
            ),
        )
        .returning();

    return updatedInquiry ?? null;
};

export const insertAssignment = async (
    { inquiryId, employeeId, assignedBy },
    executor = db,
) => {
    await executor.insert(assignments).values({
        inquiryId,
        employeeId,
        assignedBy,
    });
};

export const insertStatusHistory = async (
    { inquiryId, changedBy, fromStatus, toStatus },
    executor = db,
) => {
    await executor.insert(statusHistory).values({
        inquiryId,
        changedBy,
        fromStatus,
        toStatus,
    });
};
