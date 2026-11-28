import type { NextFunction, Request, Response } from "express";
import type { Logger } from "winston";
import couponModel from "./couponModel.js";
import { validationResult } from "express-validator";
import createHttpError from "http-errors";
import type { AuthRequest } from "../types/index.js";


export class CouponController {
    constructor(private readonly logger: Logger) { }

    create = async (req: AuthRequest, res: Response, next: NextFunction) => {
        // Validation
        const result = validationResult(req);

        if (!result.isEmpty()) {
            return next(createHttpError(400, result.array()));
        }

        const { title, code, validUpto, discount, tenant } = req.body;

        this.logger.debug(`coupon req.body title: ${title}, code: ${code}, validUpto: ${validUpto}, discount: ${discount}, tenant: ${tenant}`);

        const coupon = await couponModel.create({
            title,
            code,
            discount,
            validUpto,
            tenant
        })

        this.logger.info("New coupon created successfully.");
        return res.status(201).json(coupon);
    };
}
