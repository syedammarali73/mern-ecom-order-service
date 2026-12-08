import productCacheModel from "./productCacheModel.js"
import { validateProductMessage } from "./productMessageValidation.js";

export const handleProductUpdate = async (value: string) => {
    let parsed: unknown;
    try {
        parsed = JSON.parse(value);
    } catch (error) {
        throw new Error("Invalid product update message: failed to parse JSON", { cause: error });
    }

    const product = validateProductMessage(parsed);

    return await productCacheModel.updateOne({
        productId: product.id
    }, {
        $set: {
            priceConfiguration: product.priceConfiguration
        }
    },
        { upsert: true, runValidators: true }
    )
}
