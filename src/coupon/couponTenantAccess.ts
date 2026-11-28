import type { NextFunction, Request, Response } from "express";
import createHttpError from "http-errors";
import { validationResult } from "express-validator";
import type { AuthRequest } from "../types/index.js";
import { Roles } from "../constants.ts/index.js";

export const canAccessCouponTenant = (
    req: Request,
    res: Response,
    next: NextFunction,
) => {
    const authRequest = req as AuthRequest;

    // Admins can create coupons for any tenant. Managers are tenant-scoped.
    if (authRequest.auth.role.toLowerCase() !== Roles.MANAGER) {
        return next();
    }

    // Let the controller return the normal 400 response for malformed input.
    if (!validationResult(req).isEmpty()) {
        return next();
    }

    const managerTenant = Number(authRequest.auth.tenant);
    const couponTenant = Number(req.body.tenant);
    if (!Number.isFinite(managerTenant) || managerTenant !== couponTenant) {
        return next(createHttpError(403, "Managers can only create coupons for their tenant"));
    }

    return next();
};
