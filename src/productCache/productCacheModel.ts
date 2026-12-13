import mongoose from "mongoose";
import type { ProductPricingCache } from "../types/index.js";

const priceSchema = new mongoose.Schema({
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

const productCacheSchema = new mongoose.Schema<ProductPricingCache>({
    productId: {
        type: String,
        unique: true,
        required: true
    },
    priceConfiguration: {
        type: Map,
        of: priceSchema,
        required: true,
    }
})

export default mongoose.model("ProductPricingCache", productCacheSchema, "productCache")
