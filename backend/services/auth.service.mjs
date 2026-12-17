import { getAuthUserCacheKey } from "../middlewares/authenticate.mjs";
import { withTransaction } from "../repositories/transaction.mjs";
import {
    findCustomersPaginated,
    findEmployeeProfileName,
    findEmployeesPaginated,
    findUserForLoginByEmail,
    insertCustomerUser,
    updateEmployeeActiveStatus,
} from "../repositories/user.repository.mjs";
import AppError from "../utils/AppError.mjs";
import {
    buildCacheKey,
    getOrSetCache,
    invalidateCache,
    invalidateCachePattern,
} from "../utils/cache.mjs";
import { comparePassword, hashPassword } from "../utils/password.mjs";
import {
    employeeIdSchema,
    employeeStatusSchema,
    listUsersQuerySchema,
    loginSchema,
    registerSchema,
} from "../utils/validation/auth.validation.mjs";
import { REPORT_CACHE_KEYS } from "./report.service.mjs";

const DIRECTORY_CACHE_TTL_SECONDS = 60;

export const registerUser = async (data) => {
    const { fullName, email, password, phone } = registerSchema.parse(data);
    const passwordHash = await hashPassword(password);

    const createdUser = await withTransaction(async (tx) => {
        const user = await insertCustomerUser(
            { email, passwordHash, fullName, phone },
            tx,
        );

        if (!user) {
            throw new AppError("An Account with this email already exists.", 409);
        }

        return user;
    });

    await invalidateCachePattern("customers:list:*");

    return createdUser;
};

export const loginUser = async (data) => {
    const { email, password } = loginSchema.parse(data);

    const user = await findUserForLoginByEmail(email);

    if (!user || !user.isActive) {
        throw new AppError("Invalid Email or Password", 401);
    }

    const passMatch = await comparePassword(password, user.passwordHash);

    if (!passMatch) {
        throw new AppError("Invalid Email or Password", 401);
    }

    return {
        id: user.id,
        email: user.email,
        role: user.role,
    };
};

export const getCurrentUser = (auth) => {
    if (!auth) {
        throw new AppError("Please sign in.", 401);
    }

    const { id, email, role, fullName } = auth;

    return {
        id,
        email,
        role,
        fullName: fullName ?? "",
    };
};

export const listAllCustomers = async (queryString = {}) => {
    const params = listUsersQuerySchema.parse(queryString);

    if (params.search) {
        return findCustomersPaginated(params);
    }

    const cacheKey = buildCacheKey("customers:list", {
        page: params.page,
        limit: params.limit,
        isActive: params.isActive,
    });

    return getOrSetCache(cacheKey, DIRECTORY_CACHE_TTL_SECONDS, () =>
        findCustomersPaginated(params),
    );
};

export const listAllEmployee = async (queryString = {}) => {
    const params = listUsersQuerySchema.parse(queryString);

    if (params.search) {
        return findEmployeesPaginated(params);
    }

    const cacheKey = buildCacheKey("employees:list", {
        page: params.page,
        limit: params.limit,
        isActive: params.isActive,
    });

    return getOrSetCache(cacheKey, DIRECTORY_CACHE_TTL_SECONDS, () =>
        findEmployeesPaginated(params),
    );
};

export const setEmployeeActiveStatus = async (employeeId, body) => {
    const id = employeeIdSchema.parse(employeeId);
    const { isActive } = employeeStatusSchema.parse(body);

    const updatedUser = await updateEmployeeActiveStatus(id, isActive);

    if (!updatedUser) {
        throw new AppError("Employee not found.", 404);
    }

    const fullName = await findEmployeeProfileName(id);

    await Promise.all([
        invalidateCache(
            getAuthUserCacheKey(id),
            REPORT_CACHE_KEYS.EMPLOYEE_WORKLOAD,
        ),
        invalidateCachePattern("employees:list:*"),
        invalidateCachePattern("employees:assignable:*"),
    ]);

    return {
        ...updatedUser,
        fullName,
    };
};
