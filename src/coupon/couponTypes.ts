export interface Coupon {
    id: string;
    title: string;
    code: string;
    validUpto: Date;
    tenant: number;
    discount: number;
    createdAt: Date;
    updatedAt: Date;
}