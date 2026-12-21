
import couponModel from "../coupon/couponModel.js";
import createHttpError from "http-errors";
import type { Logger } from "winston";
import type { CartItem, ProductPricingCache, ToppingPricingCache } from "../types/index.js";
import productCacheModel from "../productCache/productCacheModel.js";
import toppingCacheModel from "../toppingCache/toppingCacheModel.js";
import type { MessageBroker } from "../types/broker.js";
import config from "config";
import { validateProductMessage } from "../productCache/productMessageValidation.js";
import { validateToppingMessage } from "../toppingCache/toppingMessageValidation.js";
import type { OrderRepository, NewOrder, OrderPagination, OrderResult } from "./orderRepository.js";
import type { CustomerService } from "../customer/customerService.js";
import orderModel from "./orderModel.js";

export class OrderService {
    constructor(
        private readonly logger: Logger,
        private readonly broker: Pick<MessageBroker, "sendMessage">,
        private readonly orderRepository: OrderRepository,
        private readonly customerService: CustomerService,
        private readonly catalogBaseUrl = process.env.CATALOG_SERVICE_URL ?? config.get<string>("catalog.baseUrl"),
    ) { }

    getOrderById = async (orderId: string, projection: Record<string, 1> = {}) => {
        return await orderModel.findOne({ _id: orderId }, projection).populate('customerId').select("-idempotencyKey").lean();
    }

    getOrder = async (orderId: string) => {
        return await orderModel.findOne({ _id: orderId });
    }

    updateOrderStatus = async (orderId: string, status: string) => {
        return await orderModel.findOneAndUpdate({ _id: orderId }, { orderStatus: status }, { returnDocument: 'after' });
    }

    enrichOrderToppings = async <T>(order: T): Promise<T> => {
        const orderRecord = order as Record<string, unknown>;
        if (!Array.isArray(orderRecord.cart)) return order;

        const cart = orderRecord.cart as Array<{ chosenConfiguration?: { selectedToppings?: Array<Record<string, unknown>> } }>;
        const toppingIds = [...new Set(cart.flatMap((item) =>
            (item.chosenConfiguration?.selectedToppings ?? [])
                .map((topping) => topping._id)
                .filter((id): id is string => typeof id === "string"),
        ))];
        if (toppingIds.length === 0) return order;

        const cachedToppings = await toppingCacheModel.find({ toppingId: { $in: toppingIds } });
        const toppingsById = new Map<string, ToppingPricingCache>(cachedToppings.map((topping) => [
            topping.toppingId,
            {
                toppingId: topping.toppingId,
                price: topping.price,
                tenantId: topping.tenantId,
                ...(topping.name ? { name: topping.name } : {}),
                ...(topping.image ? { image: topping.image } : {}),
                ...(topping.categoryId ? { categoryId: topping.categoryId } : {}),
            },
        ]));
        const missingDetails = toppingIds.filter((id) => {
            const topping = toppingsById.get(id);
            return !topping
                || typeof topping.price !== "number"
                || !Number.isFinite(topping.price)
                || !topping.name
                || !topping.image;
        });

        await Promise.all(missingDetails.map(async (id) => {
            const topping = await this.fetchAndCacheToppingPricing(id);
            if (topping) toppingsById.set(id, topping);
        }));

        for (const item of cart) {
            for (const selectedTopping of item.chosenConfiguration?.selectedToppings ?? []) {
                const id = selectedTopping._id;
                if (typeof id !== "string") continue;
                const cached = toppingsById.get(id);
                if (!cached) continue;
                Object.assign(selectedTopping, {
                    ...(cached.name ? { name: cached.name } : {}),
                    ...(cached.image ? { image: cached.image } : {}),
                    price: cached.price,
                    tenantId: cached.tenantId,
                    ...(cached.categoryId ? { categoryId: cached.categoryId } : {}),
                });
            }
        }

        return order;
    };

    getMyOrders = async (userId: string, pagination: OrderPagination) => {
        const customer = await this.customerService.getCustomer(userId);

        if (!customer) {
            throw createHttpError(404, "Customer not found");
        }

        return this.orderRepository.findByCustomerId(String(customer._id), pagination);
    };

    getAllOrders = async (tenantId?: string): Promise<OrderResult[]> => {
        return this.orderRepository.findAll(tenantId ? { tenantId } : {});
    };

    setPaymentId = async (orderId: string, paymentId: string): Promise<OrderResult> => {
        const order = await this.orderRepository.setPaymentId(orderId, paymentId);
        if (!order) throw createHttpError(404, "Order not found");
        return order;
    };

    getDiscountPercentage = async (couponCode: string | undefined, tenantId: number) => {
        const normalizedCouponCode = couponCode?.trim() ?? "";
        if (!normalizedCouponCode) return 0;

        const coupon = await couponModel.findOne({
            code: normalizedCouponCode,
            tenant: tenantId,
        });

        if (!coupon || new Date() > new Date(coupon.validUpto)) {
            return 0;
        }

        return coupon.discount;
    };

    calculateAmounts(subTotal: number, discountPercentage: number) {
        const deliveryCharges = 100;
        const discount = Math.round((subTotal * discountPercentage) / 100);
        const taxableAmount = subTotal - discount;
        const taxes = Math.round((taxableAmount * 18) / 100);
        const total = taxableAmount + taxes + deliveryCharges;

        return { discount, deliveryCharges, taxes, total };
    }

    createIdempotentOrder = async (key: string, order: NewOrder): Promise<[OrderResult]> => {
        const savedResponse = await this.orderRepository.findIdempotentResponse(key);
        if (savedResponse !== null) return [savedResponse];

        const existingOrder = await this.orderRepository.findOrderByIdempotencyKey(key);
        if (existingOrder !== null) return [existingOrder];

        try {
            return [await this.orderRepository.createOrderWithIdempotency(key, order)];
        } catch (err) {
            // A concurrent request may have won the unique-key race.
            const racedResponse = await this.orderRepository.findIdempotentResponse(key);
            if (racedResponse !== null) return [racedResponse];

            const racedOrder = await this.orderRepository.findOrderByIdempotencyKey(key);
            if (racedOrder !== null) return [racedOrder];

            throw err;
        }
    };

    calculateTotal = async (cart: CartItem[]) => {
        const productIds = [...new Set(cart.map((item) => item._id))];
        const toppingIds = [...new Set(cart.flatMap((item) =>
            item.chosenConfiguration.selectedToppings.map((topping) => topping._id),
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

            return cartTotal + item.qty * this.calculateItemPrice(item, cachedProduct, toppingsById);
        }, 0);

        return Math.round((total + Number.EPSILON) * 100) / 100;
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
            response = await fetch(`${this.catalogBaseUrl}/products/${encodeURIComponent(productId)}/pricing`);
        } catch (error) {
            this.logger.error("Catalog pricing request failed", { productId, error });
            throw createHttpError(503, `Unable to retrieve pricing for product ${productId}`);
        }

        if (response.status === 404) return null;
        if (!response.ok) {
            this.logger.error("Catalog returned an unsuccessful pricing response", { productId, status: response.status });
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
            { upsert: true, returnDocument: "after", runValidators: true },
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
            response = await fetch(`${this.catalogBaseUrl}/toppings/${encodeURIComponent(toppingId)}`);
        } catch (error) {
            this.logger.error("Catalog topping request failed", { toppingId, error });
            throw createHttpError(503, `Unable to retrieve pricing for topping ${toppingId}`);
        }

        if (response.status === 404) return null;
        if (!response.ok) {
            this.logger.error("Catalog returned an unsuccessful topping response", { toppingId, status: response.status });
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
                name: topping.name,
                image: topping.image,
                categoryId: topping.categoryId,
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
            {
                $set: {
                    price: toppingMessage.price,
                    tenantId: toppingMessage.tenantId,
                    ...(toppingMessage.name ? { name: toppingMessage.name } : {}),
                    ...(toppingMessage.image ? { image: toppingMessage.image } : {}),
                    ...(toppingMessage.categoryId ? { categoryId: toppingMessage.categoryId } : {}),
                },
            },
            { upsert: true, returnDocument: "after", runValidators: true },
        );

        if (!cachedTopping) {
            this.logger.error("Catalog topping pricing could not be persisted to cache", { toppingId });
            throw createHttpError(503, `Unable to cache pricing for topping ${toppingId}`);
        }

        this.logger.info("Cached topping pricing from catalog", { toppingId });
        return cachedTopping;
    };
}
