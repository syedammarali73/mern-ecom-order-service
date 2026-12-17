import type { Request, Response as ExpressResponse, NextFunction } from "express";
import createHttpError from "http-errors";
import type { CartItem, ProductPricingCache, ToppingPricingCache } from "../types/index.js";
import productCacheModel from "../productCache/productCacheModel.js";
import toppingCacheModel from "../toppingCache/toppingCacheModel.js";
import type { Logger } from "winston";
import config from "config";
import { validateProductMessage } from "../productCache/productMessageValidation.js";
import { validateToppingMessage } from "../toppingCache/toppingMessageValidation.js";
import type { MessageBroker } from "../types/broker.js";
import couponModel from "../coupon/couponModel.js";
import orderModel from "./orderModel.js";
import { OrderStatus, PaymentStatus } from "./orderTypes.js";
import idempotencyModel from "../idempotency/idempotencyModel.js";
import mongoose from "mongoose";


export class OrderController {
    constructor(
        private readonly logger: Logger,
        private readonly broker: Pick<MessageBroker, "sendMessage">,
        private readonly catalogBaseUrl = process.env.CATALOG_SERVICE_URL ?? config.get<string>("catalog.baseUrl"),
    ) { }

    create = async (req: Request, res: ExpressResponse, next: NextFunction) => {
        const { cart, couponCode, tenantId, paymentMode, customerId, comment, address } = req.body;
        this.logger.info("Calculating order total", {
            itemCount: cart.length,
        });

        const subTotal = await this.calculateTotal(cart);
        const normalizedCouponCode = couponCode?.trim() ?? "";
        const discountPercentage = normalizedCouponCode
            ? await this.getDiscountPercentage(normalizedCouponCode, tenantId)
            : 0;

        const DELIVERY_CHARGES = 100;
        const discountAmount = Math.round((subTotal * discountPercentage) / 100);
        const taxableAmount = subTotal - discountAmount;
        const taxes = Math.round((taxableAmount * 18) / 100);
        const finalAmount = taxableAmount + taxes + DELIVERY_CHARGES;

        this.logger.info("Order amount breakdown calculated", {
            itemCount: cart.length,
            subTotal,
            discountAmount,
            DELIVERY_CHARGES,
            taxes,
            finalAmount,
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
                    deliveryCharges: DELIVERY_CHARGES,
                    taxes,
                    total: finalAmount,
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

    private getDiscountPercentage = async (couponCode: string, tenantId: number) => {
        const coupon = await couponModel.findOne({ code: couponCode, tenant: tenantId });
        if (!coupon || new Date() > new Date(coupon.validUpto)) {
            return 0;
        }

        return coupon.discount;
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

    private calculateTotal = async (cart: CartItem[]) => {
        const productIds = [...new Set(cart.map((item) => item._id))];

        const toppingIds = [...new Set(cart.flatMap((item) =>
            item.chosenConfiguration.selectedToppings.map((topping) => {
                return topping._id
            }),
        ))];

        this.logger.debug("Looking up cached order pricing", {
            productCount: productIds.length,
            toppingCount: toppingIds.length,
        });

        const [productPricings, toppingPricings] = await Promise.all([
            productCacheModel.find({ productId: { $in: productIds } }),
            toppingIds.length > 0
                ? toppingCacheModel.find({ toppingId: { $in: toppingIds } })
                : Promise.resolve([]),
        ]);

        const productsById = new Map<string, ProductPricingCache>(
            productPricings.map((product) => [product.productId, product]),
        );

        const missingProductIds = productIds.filter((productId) => !productsById.has(productId));
        await Promise.all(missingProductIds.map(async (productId) => {
            const cachedProduct = await this.fetchAndCacheProductPricing(productId);
            if (!cachedProduct) {
                this.logger.warn("Product was not found in catalog", { productId });
                throw createHttpError(503, `Pricing is unavailable for product ${productId}`);
            }
            productsById.set(productId, cachedProduct);
        }));

        const toppingsById = new Map<string, ToppingPricingCache>(
            toppingPricings.map((topping) => [topping.toppingId, topping]),
        );

        const missingToppingIds = toppingIds.filter((toppingId) => !toppingsById.has(toppingId));
        await Promise.all(missingToppingIds.map(async (toppingId) => {
            const cachedTopping = await this.fetchAndCacheToppingPricing(toppingId);
            if (!cachedTopping) {
                this.logger.warn("Topping was not found in catalog", { toppingId });
                throw createHttpError(503, `Pricing is unavailable for topping ${toppingId}`);
            }
            toppingsById.set(toppingId, cachedTopping);
        }));

        const total = cart.reduce((cartTotal, item) => {
            const cachedProduct = productsById.get(item._id);
            if (!cachedProduct) {
                this.logger.error("Product pricing remained unavailable after catalog lookup", {
                    productId: item._id,
                });
                throw createHttpError(503, `Pricing is unavailable for product ${item._id}`);
            }

            const itemPrice = this.calculateItemPrice(item, cachedProduct, toppingsById);
            return cartTotal + item.qty * itemPrice;
        }, 0);

        return Math.round((total + Number.EPSILON) * 100) / 100;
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

    private calculateItemPrice = (
        item: CartItem,
        cachedProduct: ProductPricingCache,
        toppingsById: Map<string, ToppingPricingCache>,
    ) => {
        const productPrice = Object.entries(item.chosenConfiguration.priceConfiguration).reduce(
            (total, [configurationName, selectedOption]) => {
                const configuration = cachedProduct.priceConfiguration.get(configurationName);
                const optionPrice = configuration?.availableOptions.get(selectedOption);

                if (typeof optionPrice !== "number" || !Number.isFinite(optionPrice)) {
                    this.logger.warn("Selected product pricing option is unavailable", {
                        productId: item._id,
                        configurationName,
                        selectedOption,
                    });
                    throw createHttpError(400, `Invalid or unavailable product option: ${configurationName}/${selectedOption}`);
                }

                return total + optionPrice;
            },
            0,
        );

        const toppingsPrice = item.chosenConfiguration.selectedToppings.reduce((total, topping) => {
            const cachedTopping = toppingsById.get(topping._id);
            if (!cachedTopping) {
                this.logger.warn("Topping pricing is missing from cache", {
                    toppingId: topping._id,
                    productId: item._id,
                });
                throw createHttpError(503, `Pricing is unavailable for topping ${topping._id}`);
            }
            return total + cachedTopping.price;
        }, 0);

        return productPrice + toppingsPrice;
    };
}
