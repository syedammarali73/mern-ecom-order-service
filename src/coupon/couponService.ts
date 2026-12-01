import couponModel from "./couponModel.js"
import type { Coupon } from "./couponTypes.js"

export class CouponService {
    createCoupon = async (coupon: Coupon) => {
        return await couponModel.create({ ...coupon })
    }
}