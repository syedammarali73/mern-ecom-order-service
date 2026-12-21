import type { ToppingMessage } from "../types/index.js";

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

export const validateToppingMessage = (value: unknown): ToppingMessage => {
    if (!isRecord(value)) {
        throw new Error("Invalid topping update message: payload must be an object");
    }

    if (typeof value.id !== "string" || value.id.trim().length === 0) {
        throw new Error("Invalid topping update message: id must be a non-empty string");
    }

    if (typeof value.price !== "number" || !Number.isFinite(value.price)) {
        throw new Error("Invalid topping update message: price must be a finite number");
    }

    if (typeof value.tenantId !== "string" || value.tenantId.trim().length === 0) {
        throw new Error("Invalid topping update message: tenantId must be a non-empty string");
    }

    for (const field of ["name", "image", "categoryId"] as const) {
        const fieldValue = value[field];
        if (fieldValue !== undefined && (typeof fieldValue !== "string" || !fieldValue.trim())) {
            throw new Error(`Invalid topping update message: ${field} must be a non-empty string`);
        }
    }

    return value as unknown as ToppingMessage;
};
