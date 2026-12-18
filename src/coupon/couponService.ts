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

    updateCoupon = async (id: string, coupon: Coupon, tenant?: number) => {
        const filter = tenant === undefined ? { _id: id } : { _id: id, tenant };
        return await couponModel.findOneAndUpdate(filter, coupon, {
            returnDocument: "after",
            runValidators: true,
        });
    }

    deleteCoupon = async (id: string, tenant?: number) => {
        const filter = tenant === undefined ? { _id: id } : { _id: id, tenant };
        return await couponModel.findOneAndDelete(filter);
    }
}
