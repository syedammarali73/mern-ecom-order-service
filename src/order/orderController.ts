import type { Request, Response as ExpressResponse, NextFunction } from "express";
import createHttpError from "http-errors";
import type { ProductPricingCache, ToppingPricingCache } from "../types/index.js";
import productCacheModel from "../productCache/productCacheModel.js";
import toppingCacheModel from "../toppingCache/toppingCacheModel.js";
import type { Logger } from "winston";
import config from "config";
import { validateProductMessage } from "../productCache/productMessageValidation.js";
import { validateToppingMessage } from "../toppingCache/toppingMessageValidation.js";
import type { MessageBroker } from "../types/broker.js";
import orderModel from "./orderModel.js";
import { OrderStatus, PaymentStatus } from "./orderTypes.js";
import idempotencyModel from "../idempotency/idempotencyModel.js";
import mongoose from "mongoose";
import type { OrderService } from "./orderService.js";


export class OrderController {
    constructor(
        private readonly logger: Logger,
        private readonly broker: Pick<MessageBroker, "sendMessage">,
        private readonly orderService: OrderService,
        private readonly catalogBaseUrl = process.env.CATALOG_SERVICE_URL ?? config.get<string>("catalog.baseUrl"),
    ) { }

    create = async (req: Request, res: ExpressResponse, next: NextFunction) => {
        const { cart, couponCode, tenantId, paymentMode, customerId, comment, address } = req.body;
        this.logger.info("Calculating order total", {
            itemCount: cart.length,
        });

        const subTotal = await this.orderService.calculateTotal(
            cart,
            this.fetchAndCacheProductPricing,
            this.fetchAndCacheToppingPricing,
        );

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
                // create an order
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

                // Commit Transaction
                await session.commitTransaction();
            } catch (err) {
                // Abort Transaction
                await session.abortTransaction();
                await session.endSession();

                const message = err instanceof Error ? err.message : "Failed to create order";
                return next(createHttpError(500, message));
            } finally {
                await session.endSession();
            }
        }

        // Payment processing...

        return res.json({ newOrder: newOrder });
    };

    private publishCacheUpdate = async (topic: string, message: unknown, resourceId: string) => {
        try {
            await this.broker.sendMessage(topic, JSON.stringify(message));
            this.logger.info("Published cache update to Kafka", { topic, resourceId });
        } catch (error) {
            this.logger.error("Failed to publish cache update to Kafka", { topic, resourceId, error });
            throw createHttpError(503, `Unable to publish pricing update for ${resourceId}`);
        }
    };

    private fetchAndCacheProductPricing = async (productId: string): Promise<ProductPricingCache | null> => {
        this.logger.info("Fetching missing product pricing from catalog", { productId });

        let response: Response;
        try {
            response = await fetch(
                `${this.catalogBaseUrl}/products/${encodeURIComponent(productId)}/pricing`,
            );
        } catch (error) {
            this.logger.error("Catalog pricing request failed", { productId, error });
            throw createHttpError(503, `Unable to retrieve pricing for product ${productId}`);
        }

        if (response.status === 404) {
            return null;
        }
        if (!response.ok) {
            this.logger.error("Catalog returned an unsuccessful pricing response", {
                productId,
                status: response.status,
            });
            throw createHttpError(503, `Unable to retrieve pricing for product ${productId}`);
        }

        let productMessage: ReturnType<typeof validateProductMessage>;
        try {
            productMessage = validateProductMessage(await response.json());
        } catch (error) {
            this.logger.error("Catalog returned an invalid product pricing response", { productId, error });
            throw createHttpError(503, `Unable to retrieve pricing for product ${productId}`);
        }

        if (productMessage.id !== productId) {
            this.logger.error("Catalog returned pricing for a different product", {
                requestedProductId: productId,
                responseProductId: productMessage.id,
            });
            throw createHttpError(503, `Unable to retrieve pricing for product ${productId}`);
        }

        await this.publishCacheUpdate(config.get<string>("kafka.topic"), productMessage, productId);

        const cachedProduct = await productCacheModel.findOneAndUpdate(
            { productId },
            { $set: { priceConfiguration: productMessage.priceConfiguration } },
            { upsert: true, new: true, runValidators: true },
        );

        if (!cachedProduct) {
            this.logger.error("Catalog pricing could not be persisted to cache", { productId });
            throw createHttpError(503, `Unable to cache pricing for product ${productId}`);
        }

        this.logger.info("Cached product pricing from catalog", { productId });
        return cachedProduct;
    };

    private fetchAndCacheToppingPricing = async (toppingId: string): Promise<ToppingPricingCache | null> => {
        this.logger.info("Fetching missing topping pricing from catalog", { toppingId });

        let response: Response;
        try {
            response = await fetch(
                `${this.catalogBaseUrl}/toppings/${encodeURIComponent(toppingId)}`,
            );
        } catch (error) {
            this.logger.error("Catalog topping request failed", { toppingId, error });
            throw createHttpError(503, `Unable to retrieve pricing for topping ${toppingId}`);
        }

        if (response.status === 404) {
            return null;
        }
        if (!response.ok) {
            this.logger.error("Catalog returned an unsuccessful topping response", {
                toppingId,
                status: response.status,
            });
            throw createHttpError(503, `Unable to retrieve pricing for topping ${toppingId}`);
        }

        let toppingMessage: ReturnType<typeof validateToppingMessage>;
        try {
            const payload: unknown = await response.json();
            if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
                throw new Error("Topping response must be an object");
            }
            const topping = payload as Record<string, unknown>;
            toppingMessage = validateToppingMessage({
                id: topping._id,
                price: topping.price,
                tenantId: topping.tenantId,
            });
        } catch (error) {
            this.logger.error("Catalog returned an invalid topping pricing response", { toppingId, error });
            throw createHttpError(503, `Unable to retrieve pricing for topping ${toppingId}`);
        }

        if (toppingMessage.id !== toppingId) {
            this.logger.error("Catalog returned pricing for a different topping", {
                requestedToppingId: toppingId,
                responseToppingId: toppingMessage.id,
            });
            throw createHttpError(503, `Unable to retrieve pricing for topping ${toppingId}`);
        }

        await this.publishCacheUpdate(config.get<string>("kafka.topic1"), toppingMessage, toppingId);

        const cachedTopping = await toppingCacheModel.findOneAndUpdate(
            { toppingId },
            { $set: { price: toppingMessage.price, tenantId: toppingMessage.tenantId } },
            { upsert: true, new: true, runValidators: true },
        );

        if (!cachedTopping) {
            this.logger.error("Catalog topping pricing could not be persisted to cache", { toppingId });
            throw createHttpError(503, `Unable to cache pricing for topping ${toppingId}`);
        }

        this.logger.info("Cached topping pricing from catalog", { toppingId });
        return cachedTopping;
    };

}
