
import couponModel from "../coupon/couponModel.js";
import createHttpError from "http-errors";
import type { Logger } from "winston";
import type { CartItem, ProductPricingCache, ToppingPricingCache } from "../types/index.js";
import productCacheModel from "../productCache/productCacheModel.js";
import toppingCacheModel from "../toppingCache/toppingCacheModel.js";

type ProductPricingLoader = (productId: string) => Promise<ProductPricingCache | null>;
type ToppingPricingLoader = (toppingId: string) => Promise<ToppingPricingCache | null>;

export class OrderService {
    constructor(private readonly logger: Logger) { }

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

    calculateTotal = async (
        cart: CartItem[],
        fetchProductPricing: ProductPricingLoader,
        fetchToppingPricing: ToppingPricingLoader,
    ) => {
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
            const cachedProduct = await fetchProductPricing(productId);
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
            const cachedTopping = await fetchToppingPricing(toppingId);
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
}
