import type { Request, Response as ExpressResponse, NextFunction } from "express";
import createHttpError from "http-errors";
import type { Logger } from "winston";
import orderModel from "./orderModel.js";
import { OrderStatus, PaymentStatus } from "./orderTypes.js";
import idempotencyModel from "../idempotency/idempotencyModel.js";
import mongoose from "mongoose";
import type { OrderService } from "./orderService.js";

export class OrderController {
    constructor(
        private readonly logger: Logger,
        private readonly orderService: OrderService,
    ) { }

    create = async (req: Request, res: ExpressResponse, next: NextFunction) => {
        const { cart, couponCode, tenantId, paymentMode, customerId, comment, address } = req.body;
        this.logger.info("Calculating order total", { itemCount: cart.length });

        const subTotal = await this.orderService.calculateTotal(cart);
        const discountPercentage = await this.orderService.getDiscountPercentage(couponCode, tenantId);
        const {
            discount: discountAmount,
            deliveryCharges,
            taxes,
            total,
        } = this.orderService.calculateAmounts(subTotal, discountPercentage);

        this.logger.info("Order amount breakdown calculated", {
            itemCount: cart.length,
            subTotal,
            discountAmount,
            deliveryCharges,
            taxes,
            total,
        });

        const requestIdempotencyKey = req.headers["idempotency-key"];
        if (typeof requestIdempotencyKey !== "string" || !requestIdempotencyKey.trim()) {
            return next(createHttpError(400, "Idempotency-Key header is required"));
        }
        const idempotencyKey = requestIdempotencyKey.trim();
        const idempotency = await idempotencyModel.findOne({ key: idempotencyKey });
        const existingOrder = idempotency
            ? null
            : await orderModel.findOne({ idempotencyKey });

        let newOrder = idempotency
            ? [idempotency.response]
            : existingOrder
                ? [existingOrder]
                : [];

        if (!idempotency) {
            const session = await mongoose.startSession();
            await session.startTransaction();

            try {
                newOrder = await orderModel.create([{
                    idempotencyKey,
                    cart,
                    address,
                    comment,
                    customerId,
                    tenantId,
                    discount: discountAmount,
                    deliveryCharges,
                    taxes,
                    total,
                    paymentMode,
                    orderStatus: OrderStatus.PREPARING,
                    paymentStatus: PaymentStatus.PENDING,
                }], { session });

                await idempotencyModel.create([{ key: idempotencyKey, response: newOrder[0] }], { session });
                await session.commitTransaction();
            } catch (err) {
                await session.abortTransaction();
                await session.endSession();

                const message = err instanceof Error ? err.message : "Failed to create order";
                return next(createHttpError(500, message));
            } finally {
                await session.endSession();
            }
        }

        // Payment processing...
        return res.json({ newOrder });
    };
}
