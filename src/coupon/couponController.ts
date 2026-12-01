import type { NextFunction, Request, Response } from "express";
import type { Logger } from "winston";
import { validationResult } from "express-validator";
import createHttpError from "http-errors";
import type { AuthRequest } from "../types/index.js";
import type { CouponService } from "./couponService.js";
import type { Coupon } from "./couponTypes.js";


export class CouponController {
    constructor(private readonly logger: Logger, private readonly couponService: CouponService) { }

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
