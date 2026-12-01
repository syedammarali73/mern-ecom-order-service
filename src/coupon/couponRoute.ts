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
import { CouponService } from "./couponService.js";
import couponVerifyValidation from "./couponVerifyValidation.js";


const router = express.Router();

const couponService = new CouponService();
const couponController = new CouponController(logger, couponService);

router.get("/",
    authenticate,
    canAccess([Roles.ADMIN, Roles.MANAGER]),
    asyncWrapper((req, res, next) => couponController.getCoupons(req as AuthRequest, res as Response, next)));

router.post("/",
    authenticate,
    canAccess([Roles.ADMIN, Roles.MANAGER]),
    couponValidation,
    canAccessCouponTenant,
    asyncWrapper((req, res, next) => couponController.create(req as AuthRequest, res as Response, next as NextFunction)));

router.put("/:id",
    authenticate,
    canAccess([Roles.ADMIN, Roles.MANAGER]),
    couponValidation,
    canAccessCouponTenant,
    asyncWrapper((req, res, next) => couponController.update(req as AuthRequest, res as Response, next as NextFunction)));

router.delete("/:id",
    authenticate,
    canAccess([Roles.ADMIN, Roles.MANAGER]),
    asyncWrapper((req, res, next) => couponController.delete(req as AuthRequest, res as Response, next as NextFunction)));

router.post("/verify", authenticate, couponVerifyValidation, asyncWrapper(couponController.verify));

export default router;
