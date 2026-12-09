import mongoose from "mongoose";
import type { ToppingPricingCache } from "../types/index.js";


const toppingCacheSchema = new mongoose.Schema<ToppingPricingCache>({
    toppingId: {
        type: String,
        required: true
    },
    price: {
        type: Number,
        required: true,
    },
    tenantId: {
        type: String,
        required: true
    }
}, { timestamps: true });

toppingCacheSchema.index({ toppingId: 1 }, { unique: true })

export default mongoose.model("ToppingPricingCache", toppingCacheSchema, "toppingCache");
