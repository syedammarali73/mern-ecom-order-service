import { checkSchema } from "express-validator";

export default checkSchema({
    code: {
        in: ["body"],
        trim: true,
        notEmpty: {
            errorMessage: "Coupon code is required.",
        },
        isString: {
            errorMessage: "Coupon code must be a string.",
        },
        isLength: {
            options: { min: 1, max: 50 },
            errorMessage: "Coupon code must be between 1 and 50 characters.",
        },
        matches: {
            options: /^[A-Za-z0-9_]+$/,
            errorMessage: "Coupon code may contain only letters, numbers, and underscores.",
        },
    },
    tenant: {
        in: ["body"],
        notEmpty: {
            errorMessage: "Tenant is required.",
        },
        isInt: {
            options: { min: 1 },
            errorMessage: "Tenant must be a positive integer.",
        },
        toInt: true,
    },
});
