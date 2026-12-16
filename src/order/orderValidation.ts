import type { RequestHandler } from "express";
import createHttpError from "http-errors";
import mongoose from "mongoose";
import type { CartItem, ProductPriceConfiguration } from "../types/index.js";

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

const validateProductPriceConfiguration = (value: unknown, itemIndex: number): ProductPriceConfiguration => {
    if (!isRecord(value) || Object.keys(value).length === 0) {
        throw createHttpError(400, `Cart item ${itemIndex} must include product price configuration`);
    }

    const configuration: ProductPriceConfiguration = {};
    for (const [name, rawConfiguration] of Object.entries(value)) {
        if (!isRecord(rawConfiguration)
            || (rawConfiguration.priceType !== "base" && rawConfiguration.priceType !== "additional")
            || !isRecord(rawConfiguration.availableOptions)
            || Object.values(rawConfiguration.availableOptions).some(
                (price) => typeof price !== "number" || !Number.isFinite(price),
            )) {
            throw createHttpError(400, `Cart item ${itemIndex} has invalid product price configuration`);
        }

        configuration[name] = {
            priceType: rawConfiguration.priceType,
            availableOptions: rawConfiguration.availableOptions as Record<string, number>,
        };
    }

    return configuration;
};

const validateCart = (value: unknown): CartItem[] => {
    if (!Array.isArray(value) || value.length === 0) {
        throw createHttpError(400, "Cart must contain at least one item");
    }

    return value.map((rawItem, itemIndex) => {
        if (!isRecord(rawItem) || typeof rawItem._id !== "string" || !mongoose.isValidObjectId(rawItem._id)) {
            throw createHttpError(400, `Cart item ${itemIndex} must include a product id`);
        }

        if (typeof rawItem.name !== "string" || !rawItem.name.trim()) {
            throw createHttpError(400, `Cart item ${itemIndex} must include a product name`);
        }

        if (typeof rawItem.image !== "string" || !rawItem.image.trim()) {
            throw createHttpError(400, `Cart item ${itemIndex} must include a product image`);
        }

        if (typeof rawItem.tenantId !== "string" || !rawItem.tenantId.trim()) {
            throw createHttpError(400, `Cart item ${itemIndex} must include a tenant id`);
        }

        const priceConfiguration = validateProductPriceConfiguration(rawItem.priceConfiguration, itemIndex);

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
            if (!isRecord(topping) || typeof topping._id !== "string" || !mongoose.isValidObjectId(topping._id)) {
                throw createHttpError(400, `Cart item ${itemIndex} topping ${toppingIndex} must include a topping id`);
            }
            return { _id: topping._id };
        });

        return {
            _id: rawItem._id,
            name: rawItem.name.trim(),
            image: rawItem.image.trim(),
            tenantId: rawItem.tenantId.trim(),
            priceConfiguration,
            qty: rawItem.qty,
            chosenConfiguration: {
                priceConfiguration: selectedOptions,
                selectedToppings,
            },
        };
    });
};

const validateOrderFields = (body: Record<string, unknown>) => {
    const tenantIdValue = body.tenantId;
    const tenantId = typeof tenantIdValue === "number"
        ? tenantIdValue
        : typeof tenantIdValue === "string" && /^\d+$/.test(tenantIdValue.trim())
            ? Number(tenantIdValue.trim())
            : NaN;
    if (!Number.isSafeInteger(tenantId) || tenantId < 1) {
        throw createHttpError(400, "tenantId must be a positive integer");
    }

    const customerId = typeof body.customerId === "string" ? body.customerId.trim() : "";
    if (!customerId || !mongoose.isValidObjectId(customerId)) {
        throw createHttpError(400, "Invalid customer id");
    }

    if (typeof body.address !== "string" || !body.address.trim()) {
        throw createHttpError(400, "Address is required");
    }

    if (body.comment !== undefined && (typeof body.comment !== "string" || body.comment.length > 500)) {
        throw createHttpError(400, "Comment must be a string of at most 500 characters");
    }

    if (typeof body.paymentMode !== "string" || !["card", "cash"].includes(body.paymentMode.trim().toLowerCase())) {
        throw createHttpError(400, "Payment mode must be card or cash");
    }

    if (body.couponCode !== undefined && (
        typeof body.couponCode !== "string"
        || !body.couponCode.trim()
        || body.couponCode.trim().length > 100
    )) {
        throw createHttpError(400, "Coupon code must be a non-empty string of at most 100 characters");
    }

    body.tenantId = tenantId;
    body.customerId = customerId;
    body.address = body.address.trim();
    body.comment = typeof body.comment === "string" ? body.comment.trim() : "";
    body.paymentMode = (body.paymentMode as string).trim().toLowerCase();
    body.couponCode = typeof body.couponCode === "string" ? body.couponCode.trim() : undefined;
};

const orderValidation: RequestHandler = (req, res, next) => {
    try {
        if (!isRecord(req.body)) {
            throw createHttpError(400, "Request body must be an object");
        }

        validateOrderFields(req.body);
        req.body.cart = validateCart(req.body.cart);

        return next();
    } catch (error) {
        return next(error);
    }
};

export default orderValidation;
