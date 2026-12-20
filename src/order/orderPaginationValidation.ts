import type { RequestHandler } from "express";
import createHttpError from "http-errors";
import type { OrderPagination } from "./orderRepository.js";

const positiveInteger = (value: unknown, fallback: number): number => {
    if (value === undefined) return fallback;
    if (typeof value !== "string" || !/^\d+$/.test(value)) return NaN;
    return Number(value);
};

export const orderPaginationValidation: RequestHandler = (req, res, next) => {
    const page = positiveInteger(req.query.page, 1);
    const limit = positiveInteger(req.query.limit, 10);
    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit)
        || limit < 1 || limit > 100 || !Number.isSafeInteger((page - 1) * limit)) {
        return next(createHttpError(400, "Page must be a positive integer and limit must be between 1 and 100"));
    }

    res.locals.orderPagination = { page, limit } satisfies OrderPagination;
    return next();
};
