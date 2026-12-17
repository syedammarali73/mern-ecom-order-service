import mongoose, { Schema } from "mongoose";
import { OrderStatus, PaymentMode, PaymentStatus, type Order } from "./orderTypes.js";
import type { CartChosenConfiguration, CartItem, PriceConfiguration } from "../types/index.js";


const priceConfigurationSchema = new mongoose.Schema<PriceConfiguration>({
    priceType: {
        type: String,
        enum: ['base', 'additional'],
        required: true,
    },
    availableOptions: {
        type: Map,
        of: Number,
        required: true,
    },
}, { _id: false });

const selectedToppingSchema = new mongoose.Schema({
    _id: {
        type: String,
        required: true
    }
}, { _id: false });

const chosenConfigurationSchema = new mongoose.Schema<CartChosenConfiguration>({
    priceConfiguration: { type: Map, of: String, required: true },
    selectedToppings: { type: [selectedToppingSchema], required: true, default: [] },
}, { _id: false });


const cartSchema = new mongoose.Schema<CartItem>({
    _id: { type: String, required: true },
    name: { type: String, required: true },
    qty: { type: Number, required: true },
    image: { type: String, required: true },
    tenantId: { type: String, required: true },
    priceConfiguration: {
        type: Map,
        of: priceConfigurationSchema,
        required: true,
    },
    chosenConfiguration: { type: chosenConfigurationSchema, required: true },
})

const orderSchema = new mongoose.Schema<Order>({
    idempotencyKey: {
        type: String,
        required: true,
    },
    cart: {
        type: [cartSchema],
        required: true
    },
    address: {
        type: String,
        required: true
    },
    comment: {
        type: String,
        required: false
    },
    customerId: {
        type: Schema.Types.ObjectId,
        ref: "Customer",
        required: true
    },
    deliveryCharges: {
        type: Number,
        required: true
    },
    discount: {
        type: Number,
        required: true
    },
    taxes: {
        type: Number,
        required: true
    },
    total: {
        type: Number,
        required: true
    },
    tenantId: {
        type: String,
        required: true
    },
    orderStatus: {
        type: String,
        enum: OrderStatus
    },
    paymentMode: {
        type: String,
        enum: PaymentMode
    },
    paymentStatus: {
        type: String,
        enum: PaymentStatus
    },
    paymentId: {
        type: String,
        required: false,
        default: null
    }
}, { timestamps: true })


orderSchema.index({ idempotencyKey: 1 }, { unique: true, sparse: true });
export default mongoose.model("Order", orderSchema);
