import type { NextFunction, Request, Response } from "express";
import type { Logger } from "winston";
import { validationResult } from "express-validator";
import createHttpError from "http-errors";
import type { AuthRequest } from "../types/index.js";
import type { CouponService } from "./couponService.js";
import type { Coupon } from "./couponTypes.js";
import mongoose from "mongoose";


export class CouponController {
    constructor(private readonly logger: Logger, private readonly couponService: CouponService) { }

    getCoupons = async (req: AuthRequest, res: Response, next: NextFunction) => {
        const role = req.auth.role.toLowerCase();
        const tenantId = Number(req.auth.tenant);

        if (role === "manager" && (!req.auth.tenant || !Number.isInteger(tenantId) || tenantId < 1)) {
            return next(createHttpError(403, "Manager tenant is required"));
        }

        const coupons = await this.couponService.getCoupons(role === "manager" ? tenantId : undefined);
        return res.json(coupons);
    };

    create = async (req: AuthRequest, res: Response, next: NextFunction) => {
        // Validation
        const result = validationResult(req);

        if (!result.isEmpty()) {
            return next(createHttpError(400, result.array()));
        }

        const { title, code, validUpto, discount, tenant } = req.body;

        this.logger.debug(`coupon req.body title: ${title}, code: ${code}, validUpto: ${validUpto}, discount: ${discount}, tenant: ${tenant}`);

        const coupon = {
            title,
            code,
            discount,
            validUpto,
            tenant
        }

        const newCoupon = await this.couponService.createCoupon(coupon as Coupon);
        this.logger.info("New coupon created successfully.");

        return res.status(201).json(newCoupon);
    };

    update = async (req: AuthRequest, res: Response, next: NextFunction) => {
        const result = validationResult(req);
        if (!result.isEmpty()) {
            return next(createHttpError(400, result.array()));
        }

        const couponId = req.params.id;
        if (!couponId || !mongoose.isValidObjectId(couponId)) {
            return next(createHttpError(400, "Invalid coupon id"));
        }

        const { title, code, validUpto, discount, tenant } = req.body;
        const coupon = { title, code, validUpto, discount, tenant } as Coupon;
        const role = req.auth.role.toLowerCase();
        const tenantFilter = role === "manager" ? Number(req.auth.tenant) : undefined;

        const updatedCoupon = await this.couponService.updateCoupon(
            couponId,
            coupon,
            tenantFilter,
        );

        if (!updatedCoupon) {
            return next(createHttpError(404, "Coupon not found"));
        }

        this.logger.info(`Coupon updated successfully: ${updatedCoupon._id}`);
        return res.json(updatedCoupon);
    };

    delete = async (req: AuthRequest, res: Response, next: NextFunction) => {
        const couponId = req.params.id;
        if (!couponId || !mongoose.isValidObjectId(couponId)) {
            return next(createHttpError(400, "Invalid coupon id"));
        }

        const role = req.auth.role.toLowerCase();
        const tenantFilter = role === "manager" ? Number(req.auth.tenant) : undefined;
        if (role === "manager" && (!req.auth.tenant || tenantFilter === undefined || !Number.isInteger(tenantFilter) || tenantFilter < 1)) {
            return next(createHttpError(403, "Manager tenant is required"));
        }

        const deletedCoupon = await this.couponService.deleteCoupon(couponId, tenantFilter);
        if (!deletedCoupon) {
            return next(createHttpError(404, "Coupon not found"));
        }

        this.logger.info(`Coupon deleted successfully: ${deletedCoupon._id}`);
        return res.status(204).end();
    };

    verify = async (req: Request, res: Response, next: NextFunction) => {
        const result = validationResult(req);
        if (!result.isEmpty()) {
            return next(createHttpError(400, result.array()));
        }

        const { code, tenant } = req.body;

        const coupon = await this.couponService.verifyCoupon(code, tenant);

        if (!coupon) {
            const error = createHttpError(400, "Coupon does not exists");
            return next(error);
        }

        // validate expiry
        const currentDate = new Date();
        const couponDate = new Date(coupon.validUpto);

        if (currentDate <= couponDate) {
            return res.json({ valid: true, discount: coupon.discount });
        }

        return res.json({ valid: false, discount: 0 });
    }
}
