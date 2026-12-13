import type { Request, Response } from "express";
import createHttpError from "http-errors";
import type { CartItem, ProductPricingCache, ToppingPricingCache } from "../types/index.js";
import productCacheModel from "../productCache/productCacheModel.js";
import toppingCacheModel from "../toppingCache/toppingCacheModel.js";
import type { Logger } from "winston";

export class OrderController {
    constructor(private readonly logger: Logger) { }

    create = async (req: Request, res: Response) => {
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

        const toppingsById = new Map<string, ToppingPricingCache>(
            toppingPricings.map((topping) => [topping.toppingId, topping]),
        );

        const total = cart.reduce((cartTotal, item) => {
            const cachedProduct = productsById.get(item._id);
            if (!cachedProduct) {
                this.logger.warn("Product pricing is missing from cache", {
                    productId: item._id,
                });
                throw createHttpError(503, `Pricing is unavailable for product ${item._id}`);
            }

            const itemPrice = this.calculateItemPrice(item, cachedProduct, toppingsById);
            return cartTotal + item.qty * itemPrice;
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
}
