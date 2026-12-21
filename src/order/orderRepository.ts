import type { Order } from "./orderTypes.js";

export type NewOrder = Omit<Order, "idempotencyKey" | "customerId"> & { customerId: string };
export type OrderResult = { _id: string;[key: string]: unknown };
export type OrderPagination = { page: number; limit: number };
export type OrderPage = {
    orders: OrderResult[];
    pagination: OrderPagination & { totalItems: number; totalPages: number };
};

export interface OrderRepository {
    findIdempotentResponse(key: string): Promise<OrderResult | null>;
    findOrderByIdempotencyKey(key: string): Promise<OrderResult | null>;
    createOrderWithIdempotency(key: string, order: NewOrder): Promise<OrderResult>;
    setPaymentId(orderId: string, paymentId: string): Promise<OrderResult | null>;
    findByCustomerId(customerId: string, pagination: OrderPagination): Promise<OrderPage>;
    findAll(filter: { tenantId?: string }): Promise<OrderResult[]>;
}
