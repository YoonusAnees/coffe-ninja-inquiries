import { inArray, or } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.setConfig({ testTimeout: 20000 });

vi.mock("../middlewares/authenticate.mjs", () => ({
    getAuthUserCacheKey: (userId) => `auth:user:${userId}`,
    extractRequestToken: () => null,
    resolveUserFromToken: async () => null,
    verifyUser: (req, _res, next) => {
        const header = req.headers["x-test-user"];
        if (!header || typeof header !== "string") {
            const err = new Error("Please sign in.");
            err.name = "AppError";
            err.statusCode = 401;
            return next(err);
        }

        try {
            req.user = JSON.parse(header);
            return next();
        } catch {
            const err = new Error("Invalid test user header.");
            err.name = "AppError";
            err.statusCode = 401;
            return next(err);
        }
    },
}));

vi.mock("../middlewares/rateLimit.mjs", () => ({
    apiLimiter: (_req, _res, next) => next(),
    loginLimiter: (_req, _res, next) => next(),
    registerLimiter: (_req, _res, next) => next(),
    add: (_req, _res, next) => next(),
}));

vi.mock("../utils/cache.mjs", () => ({
    buildCacheKey: (prefix) => prefix,
    getOrSetCache: async (_key, _ttl, fetchFn) => fetchFn(),
    invalidateCache: async () => {},
    invalidateCachePattern: async () => {},
}));

vi.mock("../config/notificationSocket.mjs", () => ({
    attachNotificationSocket: () => {},
    notifyEmployeeInboxChanged: () => {},
    notifyEmployeeOfCustomerReply: () => {},
    notifyCustomerOfEmployeeReply: () => {},
}));

const { default: app } = await import("../app.mjs");
const { db } = await import("../config/db/db.mjs");
const { users } = await import("../config/db/schema/schema.users.mjs");
const { customer } = await import("../config/db/schema/schema.customers.mjs");
const { employee } = await import("../config/db/schema/schema.employees.mjs");
const { inquiries } = await import("../config/db/schema/schema.inquiries.mjs");
const { assignments } = await import("../config/db/schema/schema.assignments.mjs");
const { statusHistory } = await import("../config/db/schema/schema.statusHistory.mjs");
const { notifications } = await import("../config/db/schema/schema.notifications.mjs");

const trackedUserIds = [];
const trackedInquiryIds = [];

const createTestCustomer = async (suffix) => {
    const [user] = await db
        .insert(users)
        .values({
            email: `bola-customer-${suffix}-${Date.now()}@test.local`,
            passwordHash: "hashed-test-password",
            role: "CUSTOMER",
            isActive: true,
        })
        .returning({ id: users.id, email: users.email, role: users.role });

    trackedUserIds.push(user.id);

    await db.insert(customer).values({
        userId: user.id,
        fullName: `Customer ${suffix}`,
    });

    return { ...user, fullName: `Customer ${suffix}` };
};

const createTestEmployee = async (suffix) => {
    const [user] = await db
        .insert(users)
        .values({
            email: `bola-employee-${suffix}-${Date.now()}@test.local`,
            passwordHash: "hashed-test-password",
            role: "EMPLOYEE",
            isActive: true,
        })
        .returning({ id: users.id, email: users.email, role: users.role });

    trackedUserIds.push(user.id);

    await db.insert(employee).values({
        userId: user.id,
        fullName: `Employee ${suffix}`,
    });

    return { ...user, fullName: `Employee ${suffix}` };
};

const createTestAdmin = async (suffix) => {
    const [user] = await db
        .insert(users)
        .values({
            email: `bola-admin-${suffix}-${Date.now()}@test.local`,
            passwordHash: "hashed-test-password",
            role: "ADMIN",
            isActive: true,
        })
        .returning({ id: users.id, email: users.email, role: users.role });

    trackedUserIds.push(user.id);

    return { ...user, fullName: `Admin ${suffix}` };
};

const cleanupTrackedData = async () => {
    const conditions = [];
    if (trackedInquiryIds.length > 0) {
        conditions.push(inArray(inquiries.id, trackedInquiryIds));
    }
    if (trackedUserIds.length > 0) {
        conditions.push(inArray(inquiries.customerId, trackedUserIds));
    }

    if (conditions.length > 0) {
        const rows = await db
            .select({ id: inquiries.id })
            .from(inquiries)
            .where(conditions.length === 1 ? conditions[0] : or(...conditions));

        const idsToDelete = rows.map((row) => row.id);
        if (idsToDelete.length > 0) {
            await db
                .delete(notifications)
                .where(inArray(notifications.inquiryId, idsToDelete));
            await db
                .delete(statusHistory)
                .where(inArray(statusHistory.inquiryId, idsToDelete));
            await db
                .delete(assignments)
                .where(inArray(assignments.inquiryId, idsToDelete));
            await db
                .delete(inquiries)
                .where(inArray(inquiries.id, idsToDelete));
        }
        trackedInquiryIds.length = 0;
    }

    if (trackedUserIds.length > 0) {
        await db
            .delete(customer)
            .where(inArray(customer.userId, trackedUserIds));
        await db
            .delete(employee)
            .where(inArray(employee.userId, trackedUserIds));
        await db.delete(users).where(inArray(users.id, trackedUserIds));
        trackedUserIds.length = 0;
    }
};

describe("Inquiry BOLA and cross-role access control", () => {
    beforeEach(async () => {
        await cleanupTrackedData();
    });

    afterAll(async () => {
        await cleanupTrackedData();
    });

    it("enforces customer BOLA isolation on create, list, and detail endpoints", async () => {
        const customerA = await createTestCustomer("a");
        const customerB = await createTestCustomer("b");

        const spoofRes = await request(app)
            .post("/api/v1/inquiry")
            .set("x-test-user", JSON.stringify(customerA))
            .send({
                subject: "Spoof attempt",
                description: "Should reject customerId in payload",
                customerId: customerB.id,
            });

        expect(spoofRes.status).toBe(400);

        const createRes = await request(app)
            .post("/api/v1/inquiry")
            .set("x-test-user", JSON.stringify(customerA))
            .send({
                subject: "Screen replacement quote",
                description: "Cracked OLED screen on Pixel 8",
            });

        expect(createRes.status).toBe(201);
        const createdInquiry = createRes.body.data.inquiry;
        trackedInquiryIds.push(createdInquiry.id);

        const listBRes = await request(app)
            .get("/api/v1/inquiry/my")
            .set("x-test-user", JSON.stringify(customerB));

        expect(listBRes.status).toBe(200);
        expect(listBRes.body.data.inquiries).toHaveLength(0);

        const detailBRes = await request(app)
            .get(`/api/v1/inquiry/${createdInquiry.id}`)
            .set("x-test-user", JSON.stringify(customerB));

        expect(detailBRes.status).toBe(404);
    });

    it("enforces employee BOLA isolation on assigned list, detail, and status updates", async () => {
        const customerA = await createTestCustomer("emp-test");
        const employeeA = await createTestEmployee("a");
        const employeeB = await createTestEmployee("b");
        const admin = await createTestAdmin("a");

        const createRes = await request(app)
            .post("/api/v1/inquiry")
            .set("x-test-user", JSON.stringify(customerA))
            .send({
                subject: "Battery drain issue",
                description: "Battery drains from 80% to 0% overnight",
            });

        expect(createRes.status).toBe(201);
        const inquiryId = createRes.body.data.inquiry.id;
        trackedInquiryIds.push(inquiryId);

        const assignRes = await request(app)
            .patch(`/api/v1/inquiry/${inquiryId}/assignment`)
            .set("x-test-user", JSON.stringify(admin))
            .send({ employeeId: employeeA.id, version: 1 });

        expect(assignRes.status).toBe(200);

        const listBRes = await request(app)
            .get("/api/v1/inquiry/assigned")
            .set("x-test-user", JSON.stringify(employeeB));

        expect(listBRes.status).toBe(200);
        expect(listBRes.body.data.inquiries).toHaveLength(0);

        const detailBRes = await request(app)
            .get(`/api/v1/inquiry/assigned/${inquiryId}`)
            .set("x-test-user", JSON.stringify(employeeB));

        expect(detailBRes.status).toBe(404);

        const statusBRes = await request(app)
            .patch(`/api/v1/inquiry/assigned/${inquiryId}/status`)
            .set("x-test-user", JSON.stringify(employeeB))
            .send({ status: "IN_PROGRESS", version: 2 });

        expect(statusBRes.status).toBe(404);

        const detailARes = await request(app)
            .get(`/api/v1/inquiry/assigned/${inquiryId}`)
            .set("x-test-user", JSON.stringify(employeeA));

        expect(detailARes.status).toBe(200);
        expect(detailARes.body.data.inquiry.status).toBe("ASSIGNED");
        expect(detailARes.body.data.inquiry.version).toBe(2);
    });

    it("blocks cross-role access to restricted routes", async () => {
        const customerA = await createTestCustomer("role-test");
        const employeeA = await createTestEmployee("role-test");

        const customerAdminRes = await request(app)
            .get("/api/v1/inquiry/admin")
            .set("x-test-user", JSON.stringify(customerA));
        expect([401, 403]).toContain(customerAdminRes.status);

        const employeeAdminRes = await request(app)
            .get("/api/v1/inquiry/admin")
            .set("x-test-user", JSON.stringify(employeeA));
        expect([401, 403]).toContain(employeeAdminRes.status);

        const customerEmployeeRes = await request(app)
            .get("/api/v1/inquiry/assigned")
            .set("x-test-user", JSON.stringify(customerA));
        expect([401, 403]).toContain(customerEmployeeRes.status);

        const employeeCustomerRes = await request(app)
            .post("/api/v1/inquiry")
            .set("x-test-user", JSON.stringify(employeeA))
            .send({
                subject: "Unauthorized employee post",
                description: "Employees cannot submit customer inquiries",
            });
        expect([401, 403]).toContain(employeeCustomerRes.status);
    });
});
