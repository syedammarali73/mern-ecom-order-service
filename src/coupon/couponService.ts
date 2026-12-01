import couponModel from "./couponModel.js"
import type { Coupon } from "./couponTypes.js"

export class CouponService {
    createCoupon = async (coupon: Coupon) => {
        return await couponModel.create({ ...coupon })
    }

    verifyCoupon = async (code: string, tenant: number) => {
        return await couponModel.findOne({ code, tenant });
    }

    getCoupons = async (tenant?: number) => {
        const filter = tenant === undefined ? {} : { tenant };
        return await couponModel.find(filter).sort({ createdAt: -1 });
    }
}
