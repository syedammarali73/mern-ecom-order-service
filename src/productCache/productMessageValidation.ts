import type { ProductMessage } from "../types/index.js";

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

export const validateProductMessage = (value: unknown): ProductMessage => {
    if (!isRecord(value)) {
        throw new Error("Invalid product update message: payload must be an object");
    }

    if (typeof value.id !== "string" || value.id.trim().length === 0) {
        throw new Error("Invalid product update message: id must be a non-empty string");
    }

    if (!isRecord(value.priceConfiguration) || Object.keys(value.priceConfiguration).length === 0) {
        throw new Error("Invalid product update message: priceConfiguration must be an object");
    }

    for (const configuration of Object.values(value.priceConfiguration)) {
        if (!isRecord(configuration)) {
            throw new Error("Invalid product update message: each configuration must be an object");
        }

        const { priceType, availableOptions } = configuration;
        if (priceType !== "base" && priceType !== "additional") {
            throw new Error("Invalid product update message: priceType must be 'base' or 'additional'");
        }

        if (!isRecord(availableOptions) || Object.values(availableOptions).some(
            (optionPrice) => typeof optionPrice !== "number" || !Number.isFinite(optionPrice),
        )) {
            throw new Error("Invalid product update message: availableOptions must contain numeric prices");
        }
    }

    return value as unknown as ProductMessage;
};
