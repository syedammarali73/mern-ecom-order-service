import express, { type NextFunction, type Response } from "express";
import { CouponController } from "./couponController.js";
import logger from "../config/logger.js";
import authenticate from "../common/middleware/authenticate.js";
import { asyncWrapper } from "../utils.js";
import { canAccess } from "../common/middleware/canAccess.js";
import { Roles } from "../constants.ts/index.js";
import couponValidation from "./couponValidation.js";
import { canAccessCouponTenant } from "./couponTenantAccess.js";
import type { AuthRequest } from "../types/index.js";


const router = express.Router();
const couponController = new CouponController(logger);

router.post("/",
    authenticate,
    canAccess([Roles.ADMIN, Roles.MANAGER]),
    couponValidation,
    canAccessCouponTenant,
    asyncWrapper((req, res, next) => couponController.create(req as AuthRequest, res as Response, next as NextFunction)));

export default router;
