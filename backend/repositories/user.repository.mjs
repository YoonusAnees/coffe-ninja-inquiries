import { and, asc, desc, eq } from "drizzle-orm";

import { db } from "../config/db/db.mjs";
import { customer } from "../config/db/schema/schema.customers.mjs";
import { employee } from "../config/db/schema/schema.employees.mjs";
import { users } from "../config/db/schema/schema.users.mjs";
import { APIHelper } from "../utils/apiHelper.mjs";


export const insertCustomerUser = async (
    { email, passwordHash, fullName, phone },
    tx,
) => {
    if (!tx || tx === db) {
        throw new TypeError(
            "insertCustomerUser must be called with a transaction executor.",
        );
    }

    const [user] = await tx
        .insert(users)
        .values({
            email,
            passwordHash,
            role: "CUSTOMER",
        })
        .onConflictDoNothing({ target: users.email })
        .returning({
            id: users.id,
            email: users.email,
            role: users.role,
        });

    if (!user) {
        return null;
    }

    await tx.insert(customer).values({
        userId: user.id,
        fullName,
        phone: phone || null,
    });

    return {
        ...user,
        fullName,
    };
};

export const findUserForLoginByEmail = async (email, executor = db) => {
    const [user] = await executor
        .select({
            id: users.id,
            email: users.email,
            role: users.role,
            isActive: users.isActive,
            passwordHash: users.passwordHash,
        })
        .from(users)
        .where(eq(users.email, email))
        .limit(1);

    return user ?? null;
};

export const findAuthProfileById = async (userId, executor = db) => {
    const [dbUser] = await executor
        .select({
            id: users.id,
            email: users.email,
            role: users.role,
            isActive: users.isActive,
            customerFullName: customer.fullName,
            employeeFullName: employee.fullName,
        })
        .from(users)
        .leftJoin(customer, eq(customer.userId, users.id))
        .leftJoin(employee, eq(employee.userId, users.id))
        .where(eq(users.id, userId))
        .limit(1);

    if (!dbUser) {
        return null;
    }

    return {
        id: dbUser.id,
        email: dbUser.email,
        role: dbUser.role,
        isActive: dbUser.isActive,
        fullName: dbUser.customerFullName ?? dbUser.employeeFullName ?? "",
    };
};

export const findCustomersPaginated = async (params, executor = db) => {
    const query = executor
        .select({
            id: users.id,
            fullName: customer.fullName,
            email: users.email,
            phone: customer.phone,
            isActive: users.isActive,
            createdAt: users.createdAt,
        })
        .from(customer)
        .innerJoin(users, eq(users.id, customer.userId))
        .orderBy(desc(users.createdAt), asc(users.id));

    const result = await new APIHelper(query, params, [
        eq(users.role, "CUSTOMER"),
    ])
        .search(customer.fullName)
        .filter({ isActive: users.isActive })
        .pagination();

    return {
        customers: result.rows,
        pagination: result.pagination,
    };
};

export const findEmployeesPaginated = async (params, executor = db) => {
    const query = executor
        .select({
            id: users.id,
            fullName: employee.fullName,
            email: users.email,
            isActive: users.isActive,
            createdAt: users.createdAt,
        })
        .from(employee)
        .innerJoin(users, eq(users.id, employee.userId))
        .orderBy(desc(users.createdAt), asc(users.id));

    const result = await new APIHelper(query, params, [
        eq(users.role, "EMPLOYEE"),
    ])
        .search(employee.fullName)
        .filter({ isActive: users.isActive })
        .pagination();

    return {
        employees: result.rows,
        pagination: result.pagination,
    };
};

export const findAssignableEmployeesPaginated = async (params, executor = db) => {
    const query = executor
        .select({
            id: users.id,
            fullName: employee.fullName,
            email: users.email,
        })
        .from(employee)
        .innerJoin(users, eq(users.id, employee.userId))
        .orderBy(asc(employee.fullName), asc(users.id));

    const result = await new APIHelper(query, params, [
        eq(users.role, "EMPLOYEE"),
        eq(users.isActive, true),
    ])
        .search(employee.fullName)
        .pagination();

    return {
        employees: result.rows,
        pagination: result.pagination,
    };
};

export const findEmployeeAssigneeForShare = async (employeeId, tx) => {
    if (!tx || tx === db) {
        throw new TypeError(
            "findEmployeeAssigneeForShare must be called with a transaction executor.",
        );
    }

    const [assignee] = await tx
        .select({
            role: users.role,
            isActive: users.isActive,
        })
        .from(employee)
        .innerJoin(users, eq(users.id, employee.userId))
        .where(eq(employee.userId, employeeId))
        .for("share");

    return assignee ?? null;
};

export const updateEmployeeActiveStatus = async (
    employeeId,
    isActive,
    executor = db,
) => {
    const [updatedUser] = await executor
        .update(users)
        .set({
            isActive,
            updatedAt: new Date(),
        })
        .where(and(eq(users.id, employeeId), eq(users.role, "EMPLOYEE")))
        .returning({
            id: users.id,
            email: users.email,
            isActive: users.isActive,
            createdAt: users.createdAt,
        });

    return updatedUser ?? null;
};

export const findEmployeeProfileName = async (employeeId, executor = db) => {
    const [profile] = await executor
        .select({ fullName: employee.fullName })
        .from(employee)
        .where(eq(employee.userId, employeeId))
        .limit(1);

    return profile?.fullName ?? "";
};
