import type { RequestHandler } from "express";
import createHttpError from "http-errors";
import { OrderStatus } from "./orderTypes.js";

const validStatuses = new Set<string>(Object.values(OrderStatus));

const orderStatusValidation: RequestHandler = (req, res, next) => {
    if (typeof req.body?.status !== "string" || !validStatuses.has(req.body.status)) {
        return next(createHttpError(
            400,
            `status must be one of: ${Object.values(OrderStatus).join(", ")}`,
        ));
    }

    return next();
};

export default orderStatusValidation;
