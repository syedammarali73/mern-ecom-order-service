import type { Request, Response as ExpressResponse } from "express";
import createHttpError from "http-errors";
import type { CartItem, ProductPricingCache, ToppingPricingCache } from "../types/index.js";
import productCacheModel from "../productCache/productCacheModel.js";
import toppingCacheModel from "../toppingCache/toppingCacheModel.js";
import type { Logger } from "winston";
import config from "config";
import { validateProductMessage } from "../productCache/productMessageValidation.js";

export class OrderController {
    constructor(
        private readonly logger: Logger,
        private readonly catalogBaseUrl = process.env.CATALOG_SERVICE_URL ?? config.get<string>("catalog.baseUrl"),
    ) { }

    create = async (req: Request, res: ExpressResponse) => {
        const cart = req.body.cart as CartItem[];
        this.logger.info("Calculating order total", {
            itemCount: cart.length,
        });

        const totalPrice = await this.calculateTotal(cart);
        this.logger.info("Order total calculated successfully", {
            itemCount: cart.length,
            totalPrice,
        });

        return res.json({ totalPrice });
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
