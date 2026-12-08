import mongoose from "mongoose";
import type { ToppingPricingCache } from "../types/index.js";

const toppingCacheSchema = new mongoose.Schema<ToppingPricingCache>({
    toppingId: {
        type: String,
        required: true,
        unique: true,
    },
    price: {
        type: Number,
        required: true,
    },
});

export default mongoose.model("ToppingPricingCache", toppingCacheSchema, "toppingCache");
