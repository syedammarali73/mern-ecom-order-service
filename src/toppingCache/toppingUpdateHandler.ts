import toppingCacheModel from "./toppingCacheModel.js";
import { validateToppingMessage } from "./toppingMessageValidation.js";

export const handleToppingUpdate = async (value: string) => {
    let parsed: unknown;
    try {
        parsed = JSON.parse(value);
    } catch (error) {
        throw new Error("Invalid topping update message: failed to parse JSON", { cause: error });
    }

    const topping = validateToppingMessage(parsed);

    return toppingCacheModel.updateOne(
        { toppingId: topping.id },
        {
            $set: {
                price: topping.price,
                tenantId: topping.tenantId,
                ...(topping.name !== undefined ? { name: topping.name } : {}),
                ...(topping.image !== undefined ? { image: topping.image } : {}),
                ...(topping.categoryId !== undefined ? { categoryId: topping.categoryId } : {}),
            }
        },
        { upsert: true, runValidators: true },
    );
};
