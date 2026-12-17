import { allowedOrigins } from "../config/cors.mjs";
import { env } from "../config/env.mjs";
import AppError from "../utils/AppError.mjs";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const getRequestOrigin = (req) => {
    if (typeof req.headers.origin === "string" && req.headers.origin) {
        return req.headers.origin;
    }

    if (typeof req.headers.referer === "string" && req.headers.referer) {
        try {
            return new URL(req.headers.referer).origin;
        } catch {
            return null;
        }
    }

    return null;
};

/**
 * Origin & Fetch-Metadata CSRF guard for state-changing API requests.
 * Blocks cross-site cookie-authenticated mutations from untrusted origins.
 */
export const verifyCsrfOrigin = (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) {
        return next();
    }

    const requestOrigin = getRequestOrigin(req);

    if (requestOrigin && !allowedOrigins.has(requestOrigin)) {
        return next(new AppError("Cross-site request blocked.", 403));
    }

    if (
        req.headers["sec-fetch-site"] === "cross-site" &&
        (!requestOrigin || !allowedOrigins.has(requestOrigin))
    ) {
        return next(new AppError("Cross-site request blocked.", 403));
    }

    if (
        env.NODE_ENV === "production" &&
        req.cookies?.token &&
        (!requestOrigin || !allowedOrigins.has(requestOrigin))
    ) {
        return next(new AppError("Cross-site request blocked.", 403));
    }

    return next();
};
