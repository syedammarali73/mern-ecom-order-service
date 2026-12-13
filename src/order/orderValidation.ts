import type { RequestHandler } from "express";
import createHttpError from "http-errors";
import type { CartItem } from "../types/index.js";

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

const validateCart = (value: unknown): CartItem[] => {
    if (!Array.isArray(value) || value.length === 0) {
        throw createHttpError(400, "Cart must contain at least one item");
    }

    return value.map((rawItem, itemIndex) => {
        if (!isRecord(rawItem) || typeof rawItem._id !== "string" || !rawItem._id.trim()) {
            throw createHttpError(400, `Cart item ${itemIndex} must include a product id`);
        }

        if (typeof rawItem.qty !== "number" || !Number.isSafeInteger(rawItem.qty) || rawItem.qty < 1) {
            throw createHttpError(400, `Cart item ${itemIndex} quantity must be a positive integer`);
        }

        const chosenConfiguration = rawItem.chosenConfiguration;
        if (!isRecord(chosenConfiguration)
            || !isRecord(chosenConfiguration.priceConfiguration)
            || Object.keys(chosenConfiguration.priceConfiguration).length === 0
            || !Array.isArray(chosenConfiguration.selectedToppings)) {
            throw createHttpError(400, `Cart item ${itemIndex} has an invalid configuration`);
        }

        const selectedOptions: Record<string, string> = {};
        for (const [configurationName, optionName] of Object.entries(chosenConfiguration.priceConfiguration)) {
            if (!configurationName || typeof optionName !== "string" || !optionName.trim()) {
                throw createHttpError(400, `Cart item ${itemIndex} has an invalid price selection`);
            }
            selectedOptions[configurationName] = optionName;
        }

        const selectedToppings = chosenConfiguration.selectedToppings.map((topping, toppingIndex) => {
            if (!isRecord(topping) || typeof topping._id !== "string" || !topping._id.trim()) {
                throw createHttpError(400, `Cart item ${itemIndex} topping ${toppingIndex} must include a topping id`);
            }
            return { _id: topping._id };
        });

        return {
            _id: rawItem._id,
            qty: rawItem.qty,
            chosenConfiguration: {
                priceConfiguration: selectedOptions,
                selectedToppings,
            },
        };
    });
};

const orderValidation: RequestHandler = (req, res, next) => {
    try {
        if (!isRecord(req.body)) {
            throw createHttpError(400, "Request body must be an object");
        }
        req.body.cart = validateCart(req.body.cart);
        return next();
    } catch (error) {
        return next(error);
    }
};

export default orderValidation;
