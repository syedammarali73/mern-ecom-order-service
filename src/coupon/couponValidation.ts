import { checkSchema } from "express-validator";

export default checkSchema({
    title: {
        in: ["body"],
        trim: true,
        notEmpty: {
            errorMessage: "Title is required.",
        },
        isString: {
            errorMessage: "Title must be a string.",
        },
        isLength: {
            options: { max: 100 },
            errorMessage: "Title must be at most 100 characters.",
        },
    },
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
            errorMessage: "Coupon code must be at most 50 characters.",
        },
        matches: {
            options: /^[A-Za-z0-9_]+$/,
            errorMessage: "Coupon code may contain only letters, numbers, and underscores.",
        },
    },
    validUpto: {
        in: ["body"],
        notEmpty: {
            errorMessage: "Coupon expiry date is required.",
        },
        isISO8601: {
            options: { strict: true },
            errorMessage: "Coupon expiry date must be a valid ISO 8601 date.",
        },
        toDate: true,
    },
    discount: {
        in: ["body"],
        notEmpty: {
            errorMessage: "Discount is required.",
        },
        isFloat: {
            errorMessage: "Discount must be a number.",
        },
        toFloat: true,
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
